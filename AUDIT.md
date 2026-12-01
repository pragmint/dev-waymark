# Design Decision Audit

**Scope**: whole repo
**Decisions found**: 32 binding (0 ADRs, 27 scattered, 5 undocumented enforcement), 0 proposed, 0 rejected/superseded
**Enforcement**: 8 enforced · 3 partial · 20 unenforced · 1 broken

## Summary

The repo is consistent where a tool enforces the rule: formatting, `no-explicit-any`, unused-var naming, the custom ESLint rules, source access only through the repositories, and the Python pipeline's idioms. Most of the written decisions (20 of 32) are prose that no deterministic gate checks, and several of them are already broken by the code. Examples: `parseDate()` is never imported, handlers import `src/frontend/` despite the layer rule, client scripts reimplement the date-range and filter-tree logic from `src/domain/`/`src/schemas/`, and literal control heights sit next to the `--control-height` token. The gates are thin. There is no CI, the pre-commit hook is opt-in, `bun test` runs in no deterministic gate, and `tsc` doesn't cover `scripts/`, `test/` or the container job. `CLAUDE.md` describes a post-edit hook and an error handler that no longer exist. The places that most need a human decision:

- how request bodies are validated
- whether handlers may import Pages
- where shared types and filter-tree logic live
- logging (`logger` vs `console`)
- how scripts spawn subprocesses
- how test cases are written

Baseline: `git status` shows only `.claude/skills/design-decision-audit/SKILL.md` modified, which affects no audited code. `bun check` passes. `bun test` passes (892 pass, 0 fail, 35 files). Its output includes an unsilenced `console.error` from `src/db/lineageRepository.ts:103`. The Grep and Glob tools weren't available in this session, so `git grep` and `git ls-files` were used instead.

| Category             | High | Low |
| -------------------- | ---- | --- |
| Drift                | 7    | 3   |
| Broken enforcement   | 1    | 0   |
| Partial enforcement  | 3    | 0   |
| Unenforced decision  | 2    | 0   |
| More than one way    | 9    | 2   |
| Unwritten convention | 2    | 2   |

## Decision inventory

"Gates" means `bun check` and `bun check:commit`. No CI exists.

| Decision                          | Source                                            | Rule                                                                                                 | Enforcement                                                                          | Status     |
| --------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ---------- |
| S1 Layer dependency               | CLAUDE.md "Layer responsibilities"                | domain/db/handlers never import `src/frontend/`                                                      | `no-restricted-imports` blocks `*/frontend/scripts/*` only (eslint.config.js:86-103) | Partial    |
| S2 Thin handlers                  | CLAUDE.md                                         | Handlers hold no business logic                                                                      | none                                                                                 | Unenforced |
| S3 Source access via repositories | CLAUDE.md "Data sources"                          | Entities only via entityRepository, lineage only via lineageRepository                               | none                                                                                 | Unenforced |
| S4 Source read-only, stores apart | CLAUDE.md; memory/project_db_architecture.md      | Never write to source; app state through `src/db/appState/`                                          | none                                                                                 | Unenforced |
| S5 Domain-agnostic templates      | CLAUDE.md "Visualization templates"               | No field, customer or dataset names; template-specific things are slots                              | none                                                                                 | Unenforced |
| S6 Golden dataset                 | CLAUDE.md                                         | Never write behavior that depends on it                                                              | none                                                                                 | Unenforced |
| S7 Series parity                  | CLAUDE.md                                         | Change `seriesSql` and `groupEntities` together                                                      | test `src/db/seriesSql.test.ts:144-172`, run by no gate                              | Partial    |
| S8 Shared date ranges             | CLAUDE.md                                         | Every template works across all `DateRangePeriod`s via `dateRange.ts`; never reimplement range logic | none                                                                                 | Unenforced |
| S9 Pipeline isolation             | CLAUDE.md "Data pipeline"                         | Nothing in `src/` imports `pipeline/` or the reverse                                                 | none                                                                                 | Unenforced |
| S10 Test placement                | CLAUDE.md; bun-tester.md:94-97                    | `*.test.ts` sits alongside its source                                                                | none (bunfig `root=./src` only)                                                      | Unenforced |
| S11 Prettier style                | CLAUDE.md "Code style"                            | single quotes, es5 commas, width 100                                                                 | prettier in gates                                                                    | Enforced   |
| S12 TS lint basics                | CLAUDE.md                                         | `no-explicit-any`; unused vars start with `_`                                                        | ESLint in gates                                                                      | Enforced   |
| S13 Zod validation                | CLAUDE.md                                         | Zod 4 for all runtime schema validation                                                              | none                                                                                 | Unenforced |
| S14 Schema types                  | CLAUDE.md; .claude/info/zod-schema-conventions.md | No `interface` in `src/schemas/`; types from `z.infer`; narrow commented exception                   | fitness script, `export interface` regex, `check` only                               | Partial    |
| S15 Imports first                 | CLAUDE.md                                         | All imports before executable code                                                                   | none                                                                                 | Unenforced |
| S16 parseDate                     | CLAUDE.md "Shared utilities"                      | Server-side date parsing via `parseDate()`                                                           | none                                                                                 | Unenforced |
| S17 Control height                | CLAUDE.md "CSS conventions"; main.scss:21-24      | Row controls use `var(--control-height)`                                                             | none                                                                                 | Unenforced |
| S18 No inline layout              | CLAUDE.md                                         | Non-trivial layout goes in classes, not inline styles                                                | none                                                                                 | Unenforced |
| S19 Breakpoints                   | CLAUDE.md                                         | Layout holds at 720/480; responsive blocks at the bottom of main.scss                                | none                                                                                 | Unenforced |
| S20 Hooks                         | CLAUDE.md "Hooks"                                 | Post-edit `bun check`; pre-commit `check:commit` + `check:pipeline`                                  | post-edit hook absent; pre-commit opt-in                                             | Broken     |
| S21 Table contract                | pipeline/CONTRACT.md                              | Job output rules (`_row_id`, `_sources`, `_fields`, facts not answers)                               | runner.py checks + verify.py; pytest in `check:pipeline`                             | Enforced   |
| S22 EAV intent                    | memory/project_eav_design_intent.md               | Don't promote metadata to columns; don't hardcode team-specific values                               | none                                                                                 | Unenforced |
| S23 Where new data goes           | memory/project_db_architecture.md                 | Persistence → AppStateRepository + migration; source reads → repositories; source data → pipeline    | none                                                                                 | Unenforced |
| S24 Naming and locality           | .claude/agents/code-standardizer.md               | File named after primary export; uniform sibling structure; local helpers                            | Stop agent hook only                                                                 | Unenforced |
| S25 Test style                    | .claude/agents/bun-tester.md                      | Arrange/Act/Assert; `bun:test`; purity first                                                         | none                                                                                 | Unenforced |
| S26 Coverage                      | .claude/settings.json Stop hooks                  | ≥85% line coverage; changed pure logic has a sibling test                                            | Stop command and agent hooks only                                                    | Unenforced |
| S27 Logic placement               | .claude/commands/fix-audit-finding.md:84-87       | Domain logic in `src/domain/`; no catch-all `utils/`                                                 | none                                                                                 | Unenforced |
| U1                                | eslint-rules/no-nested-try.js                     | No nested `try` in one function                                                                      | ESLint in gates                                                                      | Enforced   |
| U2                                | eslint-rules/no-inline-enoent-check.js            | Use `isEnoentError()`                                                                                | ESLint in gates                                                                      | Enforced   |
| U3                                | eslint.config.js:67                               | Code-block cyclomatic complexity limit                                                               | ESLint in gates                                                                      | Enforced   |
| U4                                | eslint.config.js:72-77                            | `no-console` in `src/frontend/**`                                                                    | ESLint in gates                                                                      | Enforced   |
| U5                                | eslint.config.js:86-103                           | Non-frontend `src` never imports `frontend/scripts`                                                  | ESLint in gates                                                                      | Enforced   |

## Findings

### [HIGH] Broken enforcement: CLAUDE.md describes a post-edit hook and an error handler that don't exist

**Decision**: S20 (CLAUDE.md "Hooks"); CLAUDE.md "Layer responsibilities" (`index.tsx` holds the "error handler")
**Location**: `CLAUDE.md` "Hooks" section; `.claude/settings.json:21-49`; `index.tsx:69-121`; `.claude/agents/bun-tester.md:121`; `.claude/commands/fix-audit-finding.md:89`
**Confidence**: `.claude/settings.json` has only `Stop` hooks and no `PostToolUse`. Git history shows the per-edit hook was moved to Stop on 2026-02-19 and cut on 2026-03-30. `git grep onError` finds nothing; it was last removed in e850557 (2026-05-14).

Agents are told that edits get blocked on lint, format or type errors after every Edit or Write. Nothing like that happens: `bun check` runs only at Stop, and only through a command hook. An agent that relies on that feedback can leave broken code in place mid-task. A malformed JSON body on any `/api/*` route throws from `c.req.json()` and gets Hono's default 500, because no `app.onError` exists. The pre-commit hook works only after someone runs `bun install-hooks`.

**Suggested fix**: Either restore a `PostToolUse` hook in `.claude/settings.json` (matcher `Edit|Write`, command `scripts/claude_hooks/check.sh`), or rewrite CLAUDE.md "Hooks", `bun-tester.md:121` and `fix-audit-finding.md:89` to describe the Stop hooks. Then either add `app.onError` to `index.tsx` or drop "error handler" from the `index.tsx` description. Make the pre-commit hook non-optional by running `bun install-hooks` from a `prepare` script in `package.json`.

---

### [HIGH] Partial enforcement: no CI, and unit tests run in no deterministic gate

**Decision**: S7, S10, S26, and every decision a test guards
**Location**: `package.json:15-17` (`check`, `check:commit`); `scripts/install-hooks.ts:10`; no `.github/` at the repo root (the only workflows are under `pipeline/templates/client-app/`)
**Confidence**: `check:commit` and `check:pipeline` are the only hook commands, and neither runs `bun test`. `bun test` runs only from `scripts/claude_hooks/test.sh`, a Stop hook.

`seriesSql.test.ts`, which holds `groupEntities` and the SQL aggregation equal, can go red without blocking a commit. The 85% coverage threshold exists only in `scripts/claude_hooks/coverage.sh:17`.

**Suggested fix**: Add a CI workflow (`.github/workflows/check.yml`) that runs `bun check`, `bun test --coverage` and `bun check:pipeline` with every `pipeline/` path treated as changed. Add `bun test` to `check:commit`. Move the threshold into `bunfig.toml` (`[test] coverageThreshold = 0.85`) so `bun test --coverage` fails deterministically.

---

### [HIGH] Partial enforcement: `tsc` doesn't cover scripts, e2e tests or the container job

**Decision**: S12, and type safety generally
**Location**: `tsconfig.json:19` (`"include": ["src/**/*", "index.tsx"]`); `pipeline/containers/lead-time/package.json:7` (`typecheck` script); `scripts/check-pipeline.ts` (runs only `bun test` there)
**Confidence**: The include list is explicit. Nothing runs the container's `typecheck`.

Type errors in `scripts/*.ts`, `test/*.ts`, `playwright.config.ts` and `pipeline/containers/lead-time/src/*.ts` pass every gate. ESLint parses those files but without type information.

**Suggested fix**: Add `"scripts/**/*", "test/**/*", "playwright.config.ts"` to `tsconfig.json` `include`, or add a `tsconfig.tools.json` and append `tsc -p tsconfig.tools.json --noEmit` to `check` and `check:commit`. In `src/domain/pipelineChecks.ts`, add `['bun', 'run', 'typecheck']` for each touched container.

---

### [HIGH] Partial enforcement: the schema-type rule has a narrow check, it runs in one gate, and two sites already break the rule

**Decision**: S14 (.claude/info/zod-schema-conventions.md)
**Location**: `scripts/check-no-manual-interfaces-in-schemas.ts:17` (regex `^\s*export\s+interface\s+`); `package.json:17` (`check:commit` omits the script); `src/schemas/filterTree.ts:44-54` (manual `FilterGroup`, `FilterNode`, `FilterTree`); `src/schemas/visualizationTemplate.ts:79-84` (`TemplateDefinition`, no schema)
**Confidence**: The two types are hand-written `type` aliases, not `z.infer`. Neither carries the comment the exception requires, and neither uses `.passthrough()` with `.transform()`.

The doc says "All exported types must be derived from schemas". The check only catches `export interface`. `FilterGroup` is written by hand because the schema is recursive, a case the documented exception doesn't cover. An agent can't tell whether recursive schemas are an accepted exception.

**Suggested fix**: First decide whether recursive `z.lazy` types are an exception. If they are, add that to the Exceptions in the conventions doc and put the required comment at `filterTree.ts:44`. Migrate `TemplateDefinition` to `TemplateDefinitionSchema` plus `z.infer`. Then replace the script with ESLint: a block for `src/schemas/**/*.ts` (ignoring `*.test.ts`) with `no-restricted-syntax` selectors `TSInterfaceDeclaration` and `ExportNamedDeclaration > TSTypeAliasDeclaration[typeAnnotation.type='TSTypeLiteral']`. Message: "Derive types with z.infer<typeof Schema> (.claude/info/zod-schema-conventions.md)". That runs in both gates. Sites to migrate: `filterTree.ts:44`, `visualizationTemplate.ts:79`.

---

### [HIGH] Drift: handlers import from `src/frontend/`, against the layer rule

**Decision**: S1
**Location**: `src/handlers/dashboardsHandler.tsx:37-38`, `src/handlers/entitiesHandler.tsx:9`, `src/handlers/entityDetailHandler.tsx:4`, `src/handlers/lineageHandler.tsx:18-20`
**Confidence**: `git grep` shows 7 imports from `../frontend/Pages/` in `src/handlers/`.

CLAUDE.md says handlers "must never import from `src/frontend/`" and also that handlers "render a Page component". The two statements contradict each other, and the code follows the second. `dashboardsHandler.tsx:38` also imports data types (`DashboardCard`, `DashboardCardComparison`) from a Page. The lint rule only blocks `frontend/scripts`, so an import from `src/domain/` or `src/db/` into `frontend/Pages` would also pass.

**Suggested fix**: First decide which statement holds.

- **(a) Handlers may import Pages.** Change the CLAUDE.md wording. Add a lint block for `src/domain/**`, `src/db/**` and `src/schemas/**` with `no-restricted-imports` patterns `['**/frontend/**']`, and a block for `src/handlers/**` with patterns `['**/frontend/scripts/**', '**/frontend/components/**']`. Move `DashboardCard` and `DashboardCardComparison` to `src/schemas/` or `src/domain/`.
- **(b) The rule as written.** Rendering moves out of handlers, for example handlers return data and `index.tsx` renders. The 5 handler files above migrate first, then `**/frontend/**` is blocked for `src/handlers/**` too.

Both run in `check` and `check:commit`.

---

### [HIGH] Drift: `parseDate()` is never used; dates are parsed inline

**Decision**: S16
**Location**: `src/domain/parseDate.ts:1` (only its test imports it); inline sites `src/domain/chartDataBuilder.ts:97-98`, `:399-401`, `src/db/source/goldenFixture/golden.ts:78-79`, `:96-97`, `src/db/source/goldenFixture/lineage.ts:347-348`
**Confidence**: `git grep parseDate` finds no importer outside `parseDate.test.ts`. Each site above is a `new Date(x)` plus `isNaN(getTime())` pair.

The rule dates from 2026-05-18. Today the documented helper is dead code and the real pattern is inline parsing, so an agent that copies a nearby file breaks the rule.

**Suggested fix**: Migrate the 5 sites to `parseDate()`. Then add `no-restricted-syntax` for `src/**/*.{ts,tsx}`, ignoring `src/frontend/scripts/**`, `**/*.test.ts` and `src/domain/parseDate.ts`. Selectors: `NewExpression[callee.name='Date'][arguments.length=1]` and `CallExpression[callee.object.name='Date'][callee.property.name='parse']`. Message: "Parse dates with parseDate() (src/domain/parseDate.ts)". It runs in both gates. The selector also flags `new Date(Date.UTC(...))` and `new Date(ms)` in `dateRange.ts:114-127`, `chartDataBuilder.ts:142-206` and the fixture generators. Either narrow it to `arguments.0.type!='CallExpression'` and accept numeric constructions, or migrate those too. The rule as written covers only parsing, so the narrower selector matches it.

---

### [HIGH] Drift: the client script reimplements date-range logic

**Decision**: S8 ("via the shared `src/domain/dateRange.ts` mechanism — never reimplement range logic"); CLAUDE.md ("Frontend scripts may import from `src/schemas/` and `src/domain/`")
**Location**: `src/frontend/scripts/dashboard.ts:1711-1731` (`buildRangeQueryParams` mirrors `dateRangeToQueryParts`, `src/domain/dateRange.ts:87`); `:2120-2140` (`readRangeFromUrl` mirrors `parseDateRangeFromQuery`, `dateRange.ts:52`; hardcoded period list at `:2123`); `:51-59` (`DateRangeState` duplicates `DateRange`, `dateRange.ts:9`)
**Confidence**: The comment at `dashboard.ts:1711-1713` says the script "is a standalone bundle with no server-side imports". `scripts/build.ts:14` bundles imports, and `filters.ts:5` has imported domain code at runtime since 2026-06-24. The duplicate was added in bd61914 on 2026-07-20.

A new `DateRangePeriod` or query parameter has to be added in two places, and only one of them is tested.

**Suggested fix**: Import `dateRangeToQueryParts`, `parseDateRangeFromQuery`, `DateRange` and `DateRangePeriodSchema.options` from `src/domain/dateRange.ts`, and delete the copies. To stop it recurring, add a `no-restricted-syntax` block for `src/frontend/scripts/**` with selector `Literal[value=/^(rs|re|ccs|cce|cmp)=/]`. Message: "Build date-range query strings with dateRangeToQueryParts() (src/domain/dateRange.ts)". Sites: `dashboard.ts:1716-1728`.

---

### [HIGH] Drift: handlers hold business logic

**Decision**: S2, S27
**Location**: `src/handlers/dashboardsHandler.tsx:56-357` (series memoization, lookback smoothing, waymark application, the card cache); `combineWithExtras` duplicated at `dashboardsHandler.tsx:75` and `chartDataHandler.ts:17`; `src/handlers/entitiesHandler.tsx:53-98` (`findEntityTypeValue`, `resolvePreset`) and `:224-235` (entity-type tree seeding, also client-side at `src/frontend/scripts/filters.ts:171-195`); `src/handlers/testSeedHandler.ts:85-149` (template slot picking)
**Confidence**: These are pure tree and chart computations. Two of them are copied, character for character, into another handler or a client script.

An agent adding a chart feature sees that `dashboardsHandler.tsx` is where chart orchestration lives, which contradicts the documented layering.

**Suggested fix**: Move the pure functions to `src/domain/`: `combineWithExtras` → `filterUrl.ts` or a new `filterTreeOps.ts`; `resolvePreset` and the seeding → `filterUrl.ts`; card building → `chartDataBuilder.ts` or a new `dashboardCards.ts`. Then add a block for `src/handlers/**` with `no-restricted-syntax` selector `Program > FunctionDeclaration`, which allows only `export`ed handlers. Message: "Handlers are thin; put logic in src/domain/ (CLAUDE.md Layer responsibilities)". It runs in both gates. Sites the selector would flag: `dashboardsHandler.tsx:56,75,92,127,158,199,220,347,359,468`, `chartDataHandler.ts:17,22`, `entitiesHandler.tsx:36,47,53,72,100,110`, `entityPresetsHandler.tsx:6`, `lineageHandler.tsx:26,39,51`, `waymarksHandler.ts:9`, `testSeedHandler.ts:85,90`. Request-parsing helpers such as `parseVizIds` are on that list; decide whether they stay as exceptions in the decision's Exceptions section.

---

### [HIGH] Drift: executable code between imports

**Decision**: S15
**Location**: `src/db/appState/postgres.ts:7-8` (`types.setTypeParser(...)`, between the imports on lines 1-2 and lines 9-24)
**Confidence**: Read directly. No lint rule covers this.

**Suggested fix**: Move lines 7-8 below the last import. Then add `no-restricted-syntax` to the `**/*.ts, **/*.tsx` block with selector `Program > :not(ImportDeclaration) ~ ImportDeclaration`. Message: "All imports go at the top of the file (CLAUDE.md Code style)". It runs in both gates. Site to migrate: `postgres.ts:7-8`. The sweep for other sites was partial; see Not reached.

---

### [HIGH] Drift: literal heights on row controls

**Decision**: S17
**Location**: `src/styles/main.scss:329` (`.preset-combo` 32px), `:691` (`.filter-btn` 32px), `:1203` (`.btn-text` 32px), `:640` (`.filter-mode-tab` 28px, flex row at `:634-637`)
**Confidence**: Each one is a button or combo control with a literal height. The rule names exactly that case.

**Suggested fix**: Replace the four sites with `var(--control-height)`. If `.filter-mode-tab` is meant to be smaller, list it as an exception. Enforcement: add `stylelint` with `declaration-property-value-disallowed-list: { height: ['/^\\d+px$/'], 'min-height': ['/^\\d+px$/'] }`, and append `stylelint "src/styles/**/*.scss"` to `check` and `check:commit`. That rule would also flag spinner and layout heights (`:59`, `:170`, `:772`, `:1320`, `:1560`, `:1982`, `:2353`, `:2376`, `:2402`). Either scope it to control selectors with `selector-*` options, or migrate those to named tokens.

---

### [HIGH] Drift: decision sources describe architecture that no longer exists

**Decision**: S25, S27, S14
**Location**: `.claude/agents/bun-tester.md:117-119` ("Filesystem → Loaders → Parsers → …"); `.claude/info/zod-schema-conventions.md:3` (`src/parsers/`); `.claude/commands/fix-audit-finding.md:86` (`src/core/domain/`) and `:141` (`src/loaders/` and `load*FromFilesystem.ts`)
**Confidence**: `git ls-files src/parsers src/core` is empty. `src/loaders/` holds only `isEnoentError.ts`, used only by `test/runDevenv.ts:2`. The real flow is in CLAUDE.md "Data flow".

An agent that follows the tester or the fix workflow would look for layers that don't exist, or create them.

**Suggested fix**: Update the three docs to the Parquet → DuckDB → Repository flow and the real directories. Decide where `isEnoentError` lives, since the `no-inline-enoent-check` message and the override at `eslint.config.js:81` point at `src/loaders/`. A fitness test could catch stale paths: `scripts/check-doc-paths.ts` asserts that every `src/...` path in backticks in `CLAUDE.md`, `.claude/**/*.md` and `pipeline/*.md` exists, run in both gates.

---

### [HIGH] Unenforced decision: repo memory is gitignored but described as shared

**Decision**: S22, S23
**Location**: `.gitignore:39-40` (`memory/`, "local to this machine"); `.claude/agents/bun-tester.md:141`, `.claude/agents/code-standardizer.md:91` ("The project maintains a shared memory index at `memory/MEMORY.md`")
**Confidence**: `git status --ignored` lists `memory/` as ignored.

Decisions recorded there (EAV intent, the two-store rules) never reach another checkout or a CI run, and the agents are told to write new decisions there.

**Suggested fix**: Migrate both memory files into `docs/decisions/` (see Scattered decisions to migrate) and change the two agent prompts to point there. Enforcement for S23: a `no-restricted-imports` block for `src/**` ignoring `src/db/**`, with paths `pg`, `bun:sqlite` and `@duckdb/node-api`. Message: "Data access goes through src/db/ (docs/decisions/NNNN)". Runs in both gates; `index.tsx` imports only `src/db` modules, so no sites to migrate.

---

### [HIGH] Unenforced decision: the other prose-only decisions

**Decision**: S3, S4, S6, S9, S10, S25, S26
**Location**: CLAUDE.md, the agents, settings.json (see the inventory)
**Confidence**: No lint rule, script or gated test covers them. For S3, S4 and S9, `git grep` found no current violations.

| Decision | Suggested mechanism (all in `check` and `check:commit`)                                                                                                                                           | Sites to migrate first                                                                                                                                                                    |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S3       | `no-restricted-imports` with `importNames: ['getSourceAdapter']` from `**/db/source/index` in `src/**` ignoring `src/db/**`                                                                       | none                                                                                                                                                                                      |
| S4       | `src/db/entityRepository.test.ts`: assert that the source of `entityRepository.ts`, `lineageRepository.ts` and `seriesSql.ts` doesn't match `/\b(INSERT\|UPDATE\|DELETE\|COPY\|CREATE\|DROP)\b/i` | none                                                                                                                                                                                      |
| S6       | Fitness script: no non-test file in `src/` outside `src/db/source/goldenFixture/` contains `fixtures/golden`                                                                                      | `src/config.ts:23` (`DEFAULT_SOURCE_URL`). CLAUDE.md documents it as the default, so decide whether it's an exception                                                                     |
| S9       | `no-restricted-imports` pattern `**/pipeline/**` for `src/**`; for Python, a pytest that `pipeline/*.py` never imports from `src`                                                                 | none                                                                                                                                                                                      |
| S10      | Fitness script: every `src/**/*.test.ts` has a sibling with the same stem                                                                                                                         | `src/domain/csvFormulaInjection.test.ts`, `src/domain/planFromMeasuredThroughput.test.ts`, `src/handlers/entitiesExportHandler.test.ts`, `src/db/source/goldenFixture/regenerate.test.ts` |
| S25      | No deterministic mechanism expresses Arrange/Act/Assert. It remains review guidance, or the decision is narrowed to what can be checked                                                           | n/a                                                                                                                                                                                       |
| S26      | `bunfig.toml` `coverageThreshold` plus `bun test --coverage` in a gate (see the "Unit tests" finding)                                                                                             | n/a                                                                                                                                                                                       |

---

### [HIGH] More than one way: request body validation

**Decision**: S13 ("Zod 4 for all runtime schema validation")
**Location**: see table
**Confidence**: The two styles validate the same kind of input (JSON API bodies) in sibling handlers, sometimes in the same function (`dashboardsHandler.tsx:488-510`).

Malformed JSON is also handled two ways: `.catch(() => null)` in `testSeedHandler.ts:31,45,61`, and uncaught everywhere else, which gives a 500 because there is no `onError`.

| Way                                      | Sites       | Locations                                                                                                         | Facts                                                                                    |
| ---------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Zod `safeParse` on the body              | 6           | `waymarksHandler.ts:13`, `testSeedHandler.ts:32,46,62`, `dashboardsHandler.tsx:503,510`, `chartDataHandler.ts:84` | Matches S13. First added 2026-06-10 (42ea658); last added 2026-07-15 (7c15b57, waymarks) |
| `c.req.json<{…}>()` plus `typeof` checks | 3 functions | `dashboardsHandler.tsx:407-411`, `:480-498`; `chartDataHandler.ts:78-82`                                          | The generic is an unchecked cast. Added 2026-05-28 to 2026-06-26                         |
| FormData `as string \| null` casts       | 7           | `dashboardsHandler.tsx:372,386,448`; `entityPresetsHandler.tsx:16,32,51`; `:7` uses a `typeof` guard              | All form-POST handlers                                                                   |

**Suggested fix**: Decide whether every JSON body goes through a Zod schema. If so, add `no-restricted-syntax` for `src/handlers/**` with selector `CallExpression[callee.property.name='json'][callee.object.property.name='req'][typeArguments]`. Message: "Parse request bodies with a Zod schema (CLAUDE.md Code style)". Sites: `dashboardsHandler.tsx:407,480`, `chartDataHandler.ts:78`. For forms, decide between `z.object({...}).safeParse(Object.fromEntries(formData))` and the current casts. If Zod, add the selector `TSAsExpression > CallExpression[callee.property.name='get']` for the 6 cast sites.

---

### [HIGH] More than one way: client scripts redeclare shared types and filter-tree logic

**Decision**: CLAUDE.md ("Frontend scripts may import from `src/schemas/` and `src/domain/`"); S1/U5 ("Move shared types to src/schemas/")
**Location**: see table
**Confidence**: The copies are line-for-line equivalents. The comments at `filters.ts:617-618` and `:651-652` say they "mirror" the shared helpers. `filters.ts:6` already imports `cloneTreeWithoutKey` from `src/schemas/filterTree` (since 2026-07-13).

| Way                                          | Sites       | Locations                                                                                                                                                                                      | Facts                                                                                                                      |
| -------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Import from `src/schemas/` and `src/domain/` | 4 imports   | `filters.ts:5-6`, `exportCsv.ts:19-20`, `dashboard.ts:1`                                                                                                                                       | Allowed by CLAUDE.md; bundled by `scripts/build.ts:14`                                                                     |
| Local copies of types                        | 5 types     | `filters.ts:8-34` (`FilterLeaf`, `FilterGroup`, `FilterNode`, `FilterTree`, `AvailableFilter`), `dashboard.ts:51-59` (`DateRangeState`)                                                        | `filters.ts:8` `LeafOp` hand-copies `MetaFilterOpSchema` (`src/schemas/entity.ts:34`)                                      |
| Local copies of tree logic                   | 8 functions | `filters.ts:115` `emptyTree`, `:154` `canonicalize`, `:165` `treesEqual`, `:171` `mergeEntityType`, `:619` `allLeavesNegatedClient`, `:653-669` `normalizeTreeNots`/`toggleEveryLeafNotClient` | Shared versions: `src/schemas/filterTree.ts:64,115,148,164`, `src/domain/filterUrl.ts:38`. Both added 2026-06-25 (7f6250c) |
| Local JSON-embed reader                      | 2 copies    | `dashboard.ts:89`, `filters.ts:94`                                                                                                                                                             | Different signatures (fallback vs `null`)                                                                                  |

**Suggested fix**: Decide which way. If imports: delete the copies and import from `src/schemas/filterTree.ts`, `src/schemas/entity.ts` and `src/domain/dateRange.ts`. Add a `no-restricted-syntax` block for `src/frontend/scripts/**` with selectors `TSTypeAliasDeclaration[id.name=/^(FilterLeaf|FilterGroup|FilterNode|FilterTree|AvailableFilter|DateRange)$/]` and `FunctionDeclaration[id.name=/^(emptyTree|treesEqual|canonicalize)$/]`. Message: "Import shared types and helpers from src/schemas or src/domain". If copies: document the boundary (client keeps its own model) in an ADR and add a test that asserts the copies and originals behave identically.

---

### [HIGH] More than one way: server-side logging

**Decision**: none (unwritten); U4 bans `console` only in `src/frontend/**`
**Location**: see table
**Confidence**: Both are used for server diagnostics. The baseline `bun test` output shows the `console.error` at `lineageRepository.ts:103` getting past the logger's test silencing (`src/logger.ts:12`).

| Way                          | Sites | Locations                                                                                               | Facts                                                                     |
| ---------------------------- | ----- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `logger.*` (`src/logger.ts`) | 4     | `postgres.ts:99,127`; `sqlite.ts:104,136`                                                               | Structured JSON; silent under `NODE_ENV=test`. Added 2026-05-21 (b50c783) |
| `console.*`                  | 3     | `index.tsx:64`; `lineageRepository.ts:103` (added 2026-11-09, 66a6a82); `config.ts:49` (default `warn`) | Unstructured; not silenced in tests                                       |

**Suggested fix**: Decide which way. For `logger`: add `no-console: 'error'` to a block for `src/**/*.ts(x)` and `index.tsx`, ignoring `src/logger.ts`, tests and `src/db/source/goldenFixture/**`. Sites: `index.tsx:64`, `lineageRepository.ts:103`, `config.ts:49`. For `console`: delete `src/logger.ts` and migrate its 4 call sites.

---

### [HIGH] More than one way: `interface` vs `type` outside schemas

**Decision**: none outside `src/schemas/` (S14 covers only that folder)
**Location**: `src/frontend/scripts/dashboard.ts:9-61,266,741-756,974,1843,1854,2299,2308` (19 interfaces); `src/db/appState/repository.ts:17`
**Confidence**: Two client scripts declare the same kind of thing (payload and state shapes) in different syntax.

| Way         | Sites                         | Locations                                                       | Facts                                                                 |
| ----------- | ----------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------- |
| `interface` | 20                            | `dashboard.ts` (19), `repository.ts:17`                         | `dashboard.ts` interfaces date from 2026-02-05, last added 2026-07-15 |
| `type`      | ~230 declarations in 50 files | e.g. `filters.ts:8-40`, `lineageRepository.ts:28`, every schema | Matches the S14 spirit; the only form in `src/schemas/`               |

**Suggested fix**: Decide which way. For `type`: `@typescript-eslint/consistent-type-definitions: ['error', 'type']` in the `**/*.ts` block (it has an autofix), in both gates; the sites are the 20 above. For `interface`: the same rule with `'interface'`, plus an override for `src/schemas/**` that keeps `type`.

---

### [HIGH] More than one way: running subprocesses from scripts

**Decision**: none (unwritten)
**Location**: see table
**Confidence**: `install-hooks.ts:7` and `check-pipeline.ts:10` both run `git` and read stdout.

| Way                             | Sites | Locations                                                                               | Facts                                                 |
| ------------------------------- | ----- | --------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `node:child_process` `execSync` | 3     | `scripts/install-hooks.ts:7`, `scripts/worktreeIgnoreArgs.ts:11`, `eslint.config.js:17` | First 2026-07-15 (2a87c19); last 2026-11-19 (065f51c) |
| `Bun.spawn` / `Bun.spawnSync`   | 4     | `scripts/check-pipeline.ts:10,28`, `scripts/dev.ts:8`, `scripts/start.ts:8`             | First 2026-02-13; last 2026-11-19 (065f51c)           |
| Bun Shell `$`                   | 1     | `scripts/build.ts:19`                                                                   |                                                       |

`eslint.config.js` runs under Node, so Bun APIs aren't available there; that site is a legitimate exception for any Bun-only choice.

**Suggested fix**: Decide which way. For Bun: `no-restricted-imports` with paths `[{ name: 'node:child_process', importNames: ['execSync','exec','spawn','spawnSync'] }]` for `scripts/**`. Sites: `install-hooks.ts:1`, `worktreeIgnoreArgs.ts:7`. For `child_process`: `no-restricted-syntax` selector `MemberExpression[object.name='Bun'][property.name=/^spawn/]` for `scripts/**`. Sites: the 4 above.

---

### [HIGH] More than one way: colour tokens vs literal colours

**Decision**: none (unwritten); tokens are defined at `src/styles/main.scss:7-25`
**Location**: the primary colour as a literal, `rgba(13, 110, 253, …)`, at `main.scss:435,1271,1796,2199,2209`; danger red `rgba(214, 57, 57, …)` at `:2251,2293,2296,2314` with no token; `#fff` 8 times; shadows as literals at `:383,544,787,798,1344,1701,1867` alongside the `--shadow` token (`:20`)
**Confidence**: The literals repeat the exact value of `--color-primary` (`#0d6efd` = 13,110,253).

| Way                                | Sites | Locations              | Facts                                                                      |
| ---------------------------------- | ----- | ---------------------- | -------------------------------------------------------------------------- |
| `var(--color-*)` / `var(--shadow)` | ~202  | throughout `main.scss` |                                                                            |
| Literal colour or shadow           | ~36   | as above               | Literal primary rgba first 2026-06-15 (bfb3346), last 2026-11-06 (44d8eae) |

**Suggested fix**: Decide whether colours must be tokens. If so, add tokens (`--color-primary-rgb`, `--color-danger`, `--shadow-popover`), migrate the sites, and add stylelint `color-no-hex` plus `function-disallowed-list: ['rgb','rgba']` with `ignoreSelectors: [':root']`, in both gates.

---

### [HIGH] More than one way: test case function and test file naming

**Decision**: S10, S24, S25 (bun-tester shows `describe`/`it`)
**Location**: see table
**Confidence**: Both forms are `bun:test` aliases used for the same purpose. Each file uses only one.

| Way      | Sites                             | Locations                                                                                                                                                                                                                                                                            | Facts                                           |
| -------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| `it()`   | 27 files                          | e.g. `src/db/entityRepository.test.ts`, `src/schemas/filterTree.test.ts`                                                                                                                                                                                                             | bun-tester.md:58,80 shows `it`                  |
| `test()` | 8 `src` files + 2 container files | `src/domain/chartDataBuilder.test.ts`, `dateRange.test.ts`, `entityCsv.test.ts`, `exportProgress.test.ts`, `templateResolver.test.ts`, `dashboardNaming.test.ts`, `csvFormulaInjection.test.ts`, `planFromMeasuredThroughput.test.ts`; `pipeline/containers/lead-time/src/*.test.ts` | Most recent `src` addition 2026-08-20 (c4e3f13) |

Separately, 4 test files aren't named after a source module (listed under S10).

**Suggested fix**: Decide which way. For `it`: `no-restricted-syntax` selector `CallExpression[callee.name='test']` in a block for `**/*.test.ts`, with message "Use it() (docs/decisions/NNNN)"; the sites are the 10 files above. For `test`: selector `CallExpression[callee.name='it']`; the sites are the 27 files.

---

### [HIGH] More than one way: rendering a not-found HTML page

**Decision**: none (unwritten)
**Location**: see table
**Confidence**: Both are HTML GET handlers answering an unknown id with 404.

| Way                                   | Sites                   | Locations                                                       | Facts                                            |
| ------------------------------------- | ----------------------- | --------------------------------------------------------------- | ------------------------------------------------ |
| Page component inside `Layout`        | 1 handler, 4 call sites | `src/handlers/lineageHandler.tsx:51-53` → `LineageNotFoundPage` | Added 2026-11-06 (44d8eae)                       |
| Inline bare `<html>` without `Layout` | 1                       | `src/handlers/entityDetailHandler.tsx:13-24`                    | Added 2026-05-14 (e850557)                       |
| Redirect to the list page             | 1                       | `dashboardsHandler.tsx:640-642`                                 | A different user-facing choice for an unknown id |

**Suggested fix**: Decide which way. For a Page component: create a generic `NotFoundPage` in `src/frontend/Pages/` and migrate `entityDetailHandler.tsx:13-24`. Then add `no-restricted-syntax` selector `JSXOpeningElement[name.name='html']` in `src/handlers/**`, in both gates. For redirects: migrate `lineageHandler.tsx` and `entityDetailHandler.tsx`.

---

### [HIGH] More than one way: escaping string literals in SQL

**Decision**: none (unwritten); parameter binding with `?` is consistent in the repositories
**Location**: see table
**Confidence**: Each helper doubles single quotes for an SQL string literal.

| Way                                     | Sites  | Locations                                                                     | Facts                |
| --------------------------------------- | ------ | ----------------------------------------------------------------------------- | -------------------- |
| `escapeSqlString()` (private)           | 5 uses | `src/db/source/duckdb.ts:27,64,81,118,174`                                    | 2026-11-06 (6c3cef6) |
| `sqlString()` (private, adds quotes)    | 4 uses | `src/db/source/duckdbStorage.ts:3,10,15,25,28`                                | 2026-11-11 (db08c47) |
| `quote` (private)                       | 1      | `src/db/source/goldenFixture/goldenFixture.ts:94`                             |                      |
| Inline `.replace(/'/g, "''")`           | 1      | `src/db/source/goldenFixture/golden.ts:36`                                    |                      |
| Unescaped interpolation (test fixtures) | many   | `src/db/source/lineageFixture.ts:51-238`, `src/db/source/testSource.ts:60-68` | Test-only inputs     |

**Suggested fix**: Decide whether there is one exported helper (for example `sqlStringLiteral()` in `src/db/source/duckdb.ts`). If so, migrate the 4 private copies. Then add `no-restricted-syntax` selector `CallExpression[callee.property.name='replace'][arguments.1.value="''"]` for `src/**`, ignoring the helper's file, in both gates.

---

### [HIGH] Unwritten convention: e2e specs import `test` from `test/strictTest.ts`

**Decision**: none (unwritten)
**Location**: `test/*.spec.ts`, all 8 (e.g. `test/entities.spec.ts:1`, `test/dashboards.spec.ts:2`); `test/strictTest.ts:12-14`
**Confidence**: Every spec does this, and only type imports come from `@playwright/test` (`dashboards.spec.ts:1`, `hintVerify.spec.ts:1`). The reason (per-worker server and DB, to avoid cross-contaminated presets) appears only in a code comment.

A new spec that imports `test` from `@playwright/test` would share one server and bring back the 2026-07-13 contamination bug. See the proposed ADR.

**Suggested fix**: Add a block for `test/**/*.spec.ts` with `no-restricted-imports` paths `[{ name: '@playwright/test', importNames: ['test', 'expect'], message: "Import test/expect from ./strictTest (docs/decisions/NNNN)" }]`, in both gates. No sites to migrate.

---

### [HIGH] Unwritten convention: handler shape depends on the kind of route

**Decision**: none (unwritten)
**Location**: JSON API handlers (15): `dashboardsHandler.tsx:399,533,547,556,574,582,608`, `waymarksHandler.ts:22,34,50,63`, `chartDataHandler.ts:33,47,76`. Form handlers (9): `dashboardsHandler.tsx:369,380,418,425,442,456`, `entityPresetsHandler.tsx:12,26,46`. HTML page handlers (5) and one CSV download handler.
**Confidence**: Every `/api/*` handler parses `:id` with `parseInt(c.req.param('id') ?? '', 10)`. Invalid input returns `c.json({ error }, 400)`, a missing record `c.json({ error: 'Not found' }, 404)`. Every form POST redirects on any invalid input. Every handler gets repositories through `getAppStateRepo()`/`getEntityRepo()`.

Nothing documents the split, and no helper exists for the repeated id parsing (about 20 sites). See the proposed ADR.

**Suggested fix**: Document it (proposed ADR below). Optionally extract `parseIdParam(c, name)` into a shared module. A fitness test could assert that every `/api/` route in `index.tsx` maps to a handler that never calls `c.redirect`.

---

### [LOW] Drift: client scripts set layout styles inline

**Decision**: S18
**Location**: `src/frontend/scripts/dashboard.ts:1138`, `:2371` (`spacer.style.flex = '1'`), `:1315` (`previewWrap.style.marginTop = '12px'`)
**Confidence**: The rule's wording targets inline `style="display:flex;…"` in markup. Whether JS-assigned layout styles count is a judgment call. Popover positioning (`filters.ts:1280`, `dashboard.ts:584`) is dynamic and arguably out of scope.

**Suggested fix**: Add classes such as `.flex-spacer` and `.modal-preview` to `main.scss` and toggle them instead. Enforcement: `no-restricted-syntax` selector `AssignmentExpression[left.object.property.name='style'][left.property.name=/^(flex|margin|padding|width|gap|display)/]` in `src/frontend/scripts/**`. That would also flag the 12 `style.display` show/hide sites (`dashboard.ts:429,502,600`, `filters.ts:1146,1422,1432,1550,1556,1570`, …), so decide whether visibility toggling is an exception.

---

### [LOW] Drift: template code hardcodes display names

**Decision**: S5 ("Anything template-specific (which field, name, description) must be a user-configurable slot")
**Location**: `src/domain/templateResolver.ts:70` (`name: 'Duration'`), `:131` (`'Sum of values'`)
**Confidence**: These are generic series labels, not dataset names. Whether "name" in the rule covers series labels is unclear.

**Suggested fix**: If they count, add an optional `seriesLabel` slot to `DurationTrendSlotsSchema` and `FieldTrendSlotsSchema`. A deterministic guard for the dataset-specific part of S5: a test in `src/domain/templateResolver.test.ts` that reads `templateResolver.ts` and `visualizationTemplate.ts` and asserts there are no string literals matching the golden fixture's metadata keys, taken from `fixtures/golden/values/entity_metadata.parquet`.

---

### [LOW] Drift: responsive blocks aren't all at the bottom of main.scss

**Decision**: S19 ("Existing responsive blocks live at the bottom of `main.scss`")
**Location**: `src/styles/main.scss:1881` (900px), `:1895` (720px), `:1948` (480px), then about 460 lines of rules, then `:2412` (720px) and `:2423` (480px)
**Confidence**: The placement is a fact. Whether "at the bottom" means one cluster is an interpretation. The 900px breakpoint isn't one of the two documented ones.

**Suggested fix**: Merge the two clusters at the end of the file, and either document 900px or fold it in. Enforcement: a stylelint plugin or fitness script asserting that no rule follows the first `@media` at the top level, and that `max-width` values are in `{720px, 480px}` (plus 900px if accepted).

---

### [LOW] More than one way: how a repository is defined and typed

**Decision**: memory/project_db_architecture.md names both styles but no rule
**Location**: see table
**Confidence**: The contexts differ (two interchangeable app-state backends vs a single DuckDB source), so this may be a legitimate split. The boundary isn't written down.

| Way                                          | Sites                  | Locations                                                              | Facts        |
| -------------------------------------------- | ---------------------- | ---------------------------------------------------------------------- | ------------ |
| `interface` + `class implements`             | 1 interface, 2 classes | `src/db/appState/repository.ts:17`, `sqlite.ts:109`, `postgres.ts:104` | Two backends |
| Factory, type = `ReturnType<typeof create…>` | 1                      | `src/db/entityRepository.ts:370-372`                                   |              |
| Factory with an explicit type                | 1                      | `src/db/lineageRepository.ts:28,116`                                   |              |

**Suggested fix**: Decide whether this needs a rule. If so, record when each form is used. A typing-only option is `no-restricted-syntax` selector `TSTypeReference[typeName.name='ReturnType'] > TSTypeParameterInstantiation TSTypeQuery[exprName.name=/^create/]` in `src/db/**`. Site: `entityRepository.ts:370`.

---

### [LOW] More than one way: where shared non-schema types live

**Decision**: U5's message ("Move shared types to src/schemas/"); CLAUDE.md (`src/schemas/` is "Shared Zod schemas and inferred types")
**Location**: hand-written shared types in `src/domain/dateRange.ts:9,29` (`DateRange` is used by `DashboardPage.tsx:6` and mirrored client-side), `src/domain/chartDataBuilder.ts:21,35,44` (used by `DashboardPage.tsx:5` and handlers), and `src/frontend/Pages/DashboardPage.tsx:12,23` (used by `dashboardsHandler.tsx:38`)
**Confidence**: Domain-local types are reasonable, but nothing records when a type has to move to `src/schemas/`.

**Suggested fix**: Decide the rule (for example: a type crossing layers lives in `src/schemas/` as a schema). If adopted, move `DashboardCard`/`DashboardCardComparison` and, optionally, `DateRange` (as `DateRangeSchema`). Enforcement for the Page-defined case is covered by the layer finding's lint block.

---

### [LOW] Unwritten convention: which test source to build

**Decision**: CLAUDE.md ("Tests build sources with `createTestSource()`")
**Location**: `createTestSource` in `src/db/entityRepository.test.ts:51`, `seriesSql.test.ts:149`, `handlers/dashboardsHandler.test.ts:71`, `handlers/entitiesExportHandler.test.ts:43`; `writeLineageFixture` + `DuckdbSourceAdapter.create` in `src/db/lineageRepository.test.ts:19,125,254` and `test/strictTest.ts:9`; committed buckets in `src/db/source/duckdb.test.ts:38`, `goldenFixture.test.ts:52,102,133`
**Confidence**: The contexts look different (lineage needs `_sources`/`_fields`; adapter tests need the real bucket layout), but CLAUDE.md names only one way.

**Suggested fix**: Document the boundary (proposed ADR below). No lint mechanism; review guidance only.

---

### [LOW] Unwritten convention: invalidating the card cache after writes

**Decision**: none (comment only, `src/handlers/dashboardsHandler.tsx:330-335`)
**Location**: `invalidateCardCache()` callers: `dashboardsHandler.tsx:552,600`, `waymarksHandler.ts:46,59,68`, `entityPresetsHandler.tsx:42,56`
**Confidence**: Writes to visualizations, presets and waymarks call it. Dashboard writes don't, which is correct because card keys don't include dashboard membership (`:353`). A handler added for a new card input could miss it, and no test would catch that.

**Suggested fix**: Document it (proposed ADR below). Add a test in `src/handlers/dashboardsHandler.test.ts` that changes a preset, visualization or waymark through each write handler and asserts the next card build reflects it.

---

## Proposed ADRs

````markdown
---
id: 'NNNN'
title: Import e2e test and expect from test/strictTest.ts
status: proposed
date: 2026-12-01
scope:
  - 'test/**/*.spec.ts'
supersedes: []
superseded_by: null
enforcement:
  - mechanism: none
    path: null
    gates: []
---

# NNNN. Import e2e test and expect from test/strictTest.ts

## Decision

Every Playwright spec imports `test` and `expect` from `./strictTest`, never from `@playwright/test` (type-only imports from `@playwright/test` are fine).

**Canonical example:** `test/entities.spec.ts:1`

```ts
import { test, expect } from './strictTest';
```

## Context

`strictTest.ts` gives each worker its own `bun index.tsx` server and app DB (`test/strictTest.ts:12-14`). A shared server cross-contaminated preset rows (around 2026-07-13). A spec using the stock `test` would bring that back silently.

## Alternatives (rejected for new code)

| Approach                                  | Sites today | Why not                                 |
| ----------------------------------------- | ----------- | --------------------------------------- |
| `import { test } from '@playwright/test'` | 0           | Shares one server and DB across workers |

## Exceptions

`test/strictTest.ts` itself (it wraps `@playwright/test`). `test/globalSetup.ts` (type-only import).

## Enforcement

`no-restricted-imports` in a block for `test/**/*.spec.ts`: `paths: [{ name: '@playwright/test', importNames: ['test', 'expect'], message: 'Import test/expect from ./strictTest (docs/decisions/NNNN)' }]`. Runs in `bun check` and `bun check:commit`.

## Migration

None. All 8 specs comply.
````

````markdown
---
id: 'NNNN'
title: Shape handlers by route kind (API JSON, form redirect, page)
status: proposed
date: 2026-12-01
scope:
  - 'src/handlers/**/*.ts'
  - 'src/handlers/**/*.tsx'
supersedes: []
superseded_by: null
enforcement:
  - mechanism: none
    path: null
    gates: []
---

# NNNN. Shape handlers by route kind

## Decision

`/api/*` handlers return JSON. Invalid input gets `c.json({ error, details? }, 400)` and a missing record `c.json({ error: 'Not found' }, 404)`. Form POST handlers redirect on success and on any invalid input. Page handlers render a Page component. Every handler gets repositories from `getAppStateRepo()`/`getEntityRepo()` and parses `:id` with `parseInt(c.req.param('id') ?? '', 10)` plus an `isNaN` check.

**Canonical example:** `src/handlers/waymarksHandler.ts:22`

```ts
export async function waymarksListApiHandler(c: Context) {
  const repo = getAppStateRepo();
  const id = parseInt(c.req.param('id') ?? '', 10);
  if (isNaN(id)) return c.json({ error: 'Invalid id' }, 400);
  const viz = await repo.getVisualization(id);
  if (!viz) return c.json({ error: 'Not found' }, 404);
  ...
}
```

## Context

There are 15 API handlers and 9 form handlers, and they already follow this split. Nothing documents it, so a new handler could mix redirects and JSON.

## Alternatives (rejected for new code)

| Approach                   | Sites today | Why not                                           |
| -------------------------- | ----------- | ------------------------------------------------- |
| Redirect from an API route | 0           | Breaks `fetch` callers in `src/frontend/scripts/` |

## Exceptions

`entitiesExportHandler` (`src/handlers/entitiesHandler.tsx:149`) returns CSV and a 503 JSON timeout. `src/handlers/testSeedHandler.ts` (test mode only, lowercase error strings).

## Enforcement

Fitness test (`src/handlers/routeShape.test.ts`): parse `index.tsx` route registrations and assert that handlers mounted under `/api/` contain no `c.redirect(`, and that handlers on form POST routes contain no `c.json(`. Wire it into the gate that runs `bun test`.

## Migration

None found.
````

````markdown
---
id: 'NNNN'
title: Invalidate the card cache on every write that feeds a card
status: proposed
date: 2026-12-01
scope:
  - 'src/handlers/**'
supersedes: []
superseded_by: null
enforcement:
  - mechanism: none
    path: null
    gates: []
---

# NNNN. Invalidate the card cache on every write that feeds a card

## Decision

Any handler that writes a visualization, preset or waymark calls `invalidateCardCache()` from `src/handlers/dashboardsHandler.tsx` after the write succeeds.

**Canonical example:** `src/handlers/waymarksHandler.ts:58-59`

```ts
await repo.updateWaymark(id, parsed.input);
invalidateCardCache();
```

## Context

Cards are cached for 15 s, keyed by viz id and date range (`dashboardsHandler.tsx:336-357`). App state is mutable, so the TTL alone would show stale charts.

## Alternatives (rejected for new code)

| Approach        | Sites today | Why not                                  |
| --------------- | ----------- | ---------------------------------------- |
| Rely on the TTL | 0           | Up to 15 s of stale charts after an edit |

## Exceptions

Dashboard membership and order writes (`dashboardsHandler.tsx:369-464`): the card key doesn't include them.

## Enforcement

A test in `src/handlers/dashboardsHandler.test.ts` that builds a card, changes each input through its handler, and asserts the next build reflects the change.

## Migration

None.
````

````markdown
---
id: 'NNNN'
title: Choose the test source by what the test reads
status: proposed
date: 2026-12-01
scope:
  - 'src/**/*.test.ts'
  - 'test/**'
supersedes: []
superseded_by: null
enforcement:
  - mechanism: none
    path: null
    gates: []
---

# NNNN. Choose the test source by what the test reads

## Decision

Tests of entity queries and charts build sources with `createTestSource()`. Tests of lineage use `writeLineageFixture()`. Tests of snapshot resolution and the golden data read the committed buckets under `fixtures/`.

**Canonical example:** `src/db/seriesSql.test.ts:149`

```ts
source = await createTestSource(sourceRows());
```

## Context

CLAUDE.md names only `createTestSource()`, but it writes no `_sources`/`_fields` or raw tables, so lineage tests can't use it.

## Alternatives (rejected for new code)

| Approach                       | Sites today | Why not                        |
| ------------------------------ | ----------- | ------------------------------ |
| Hand-written Parquet in a test | 0           | Duplicates the fixture writers |

## Exceptions

None.

## Enforcement

Review guidance only. No deterministic rule distinguishes the contexts.

## Migration

None.
````

## Scattered decisions to migrate

| Source                                                    | Rule                                                             | Suggested ADR title                                 |
| --------------------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------- |
| CLAUDE.md Layer responsibilities                          | domain/db/handlers never import `src/frontend/`                  | Keep server layers independent of the frontend      |
| CLAUDE.md Layer responsibilities                          | Handlers are thin; no business logic                             | Keep handlers thin                                  |
| CLAUDE.md Data sources                                    | Entities and lineage only through their repositories             | Read the source only through the repositories       |
| CLAUDE.md Data sources; memory/project_db_architecture.md | Source is read-only; app state through `src/db/appState/`        | Keep the source and app-state stores apart          |
| CLAUDE.md Visualization templates                         | Templates are domain-agnostic; specifics are slots               | Make visualization templates domain-agnostic        |
| CLAUDE.md Visualization templates                         | Never write behavior that depends on the golden dataset          | Test against the golden dataset, never depend on it |
| CLAUDE.md Visualization templates                         | Change `seriesSql` and `groupEntities` together                  | Keep SQL and in-memory series aggregation equal     |
| CLAUDE.md Visualization templates                         | Templates support every `DateRangePeriod` via `dateRange.ts`     | Use the shared date-range mechanism                 |
| CLAUDE.md Data pipeline                                   | No imports between `src/` and `pipeline/`                        | Keep the pipeline and the app separate              |
| CLAUDE.md Commands                                        | Unit tests sit alongside source as `*.test.ts`                   | Co-locate unit tests                                |
| CLAUDE.md Code style                                      | Zod 4 for all runtime validation                                 | Validate runtime input with Zod                     |
| CLAUDE.md + .claude/info/zod-schema-conventions.md        | No `interface` in schemas; `z.infer` types                       | Derive schema types with z.infer                    |
| CLAUDE.md Code style                                      | Imports at the top                                               | Put all imports first                               |
| CLAUDE.md Shared utilities                                | Server-side dates via `parseDate()`                              | Parse server-side dates with parseDate()            |
| CLAUDE.md CSS conventions                                 | `var(--control-height)` for row controls                         | Size row controls with --control-height             |
| CLAUDE.md CSS conventions                                 | No inline layout styles                                          | Put layout in stylesheet classes                    |
| CLAUDE.md CSS conventions                                 | Hold at 720/480; responsive blocks at the bottom                 | Support tablet and phone breakpoints                |
| CLAUDE.md Hooks                                           | Post-edit and pre-commit checks                                  | Gate every change on check and tests                |
| CLAUDE.md Code style                                      | Prettier settings; `no-explicit-any`; `_` unused vars            | Format and lint TypeScript (already enforced)       |
| pipeline/CONTRACT.md                                      | Job output contract                                              | Follow the pipeline table contract                  |
| memory/project_eav_design_intent.md                       | Keep EAV; don't hardcode team-specific values                    | Keep entity metadata as EAV                         |
| memory/project_db_architecture.md                         | Where new persistence, reads and data go                         | Route new data to the right store                   |
| .claude/agents/code-standardizer.md                       | File named after primary export; uniform siblings; local helpers | Name files after their primary export               |
| .claude/agents/bun-tester.md                              | Arrange/Act/Assert; purity first                                 | Write unit tests purity-first                       |
| .claude/settings.json Stop hooks                          | ≥85% coverage; changed pure logic has a test                     | Hold line coverage at 85%                           |
| .claude/commands/fix-audit-finding.md                     | Domain logic in `src/domain/`; no `utils/` grab-bag              | Place shared logic in src/domain                    |
| eslint-rules/no-nested-try.js                             | No nested `try` per function                                     | No nested try                                       |
| eslint-rules/no-inline-enoent-check.js                    | Use `isEnoentError()`                                            | Check ENOENT with isEnoentError()                   |
| eslint.config.js:67                                       | Code-block complexity limit                                      | Limit cyclomatic complexity                         |
| eslint.config.js:72-77                                    | No `console` in `src/frontend/`                                  | No console in frontend code                         |
| eslint.config.js:86-103                                   | Non-frontend code never imports `frontend/scripts`               | (fold into the layer ADR)                           |

## What's consistent

- **Source access**: every entity and lineage query goes through `src/db/entityRepository.ts`/`lineageRepository.ts`. Nothing outside `src/db` calls `getSourceAdapter()` or `.query()` on the source. This holds by convention only (no gate).
- **SQL parameter binding**: repository SQL uses `?` placeholders, with id lists bound as a single JSON parameter (`idInList`, `duckdb.ts:15`; `idMatch`, `lineageRepository.ts:68`). Interpolated identifiers come from fixed maps or `quoteIdent`.
- **App-state row validation**: both backends parse rows through Zod schemas (`sqlite.ts`, `postgres.ts`).
- **Config**: `process.env` is read only in `src/config.ts`, `src/logger.ts` and the injectable default at `duckdb.ts:248`.
- **Named exports**: no default exports outside `index.tsx` and the Playwright global setup/teardown.
- **No enums**: string unions and `z.enum` throughout.
- **Formatting, `no-explicit-any`, unused vars, nested try, inline ENOENT, complexity, `no-console` in frontend**: enforced by Prettier and ESLint in `bun check` and `bun check:commit`, and currently green.
- **Pipeline (Python)**: `pathlib`, `argparse`, frozen `@dataclass`es, pytest `tmp_path` fixtures and `sys.exit(str(error))` CLIs are used uniformly. The table contract is enforced by runner checks and verify.

## Not reached

- `src/frontend/scripts/dashboard.ts` (~2400 lines) and `filters.ts` (~1650 lines) were read in sampled sections plus function listings, not line by line.
- `src/db/entityRepository.ts`, `src/domain/chartDataBuilder.ts`, `columnLineage.ts` and `lineage.ts` were checked by targeted searches, not read in full.
- The S15 "imports first" sweep covered only files read in full. The ESLint selector in that finding is the reliable search.
- Not reviewed for idioms: app-state migrations (`src/db/appState/migrations/`), the golden-fixture generators, e2e spec bodies, the pipeline's SQL jobs and `pipeline/templates/client-app/`, and Python module internals beyond idiom searches.
