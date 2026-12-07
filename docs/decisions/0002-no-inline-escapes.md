---
id: '0002'
title: No inline escapes; exceptions live in config and the decision, old violations in the baseline
status: accepted
date: 2026-12-04
scope:
  - '**/*.ts'
  - '**/*.tsx'
supersedes: []
superseded_by: null
enforcement:
  - mechanism: eslint-config
    path: eslint.config.js
    gates: [check, check:commit]
  - mechanism: eslint-rule
    path: eslint-rules/no-inline-escape-comments.js
    gates: [check, check:commit]
  - mechanism: claude-hook
    path: scripts/claude_hooks/protect-checks.ts
    gates: [PreToolUse]
---

# 0002. No inline escapes; exceptions live in config and the decision, old violations in the baseline

## Decision

Never silence a check where it fires. No `eslint-disable` or other inline ESLint config comments, no `@ts-ignore`, `@ts-expect-error` or `@ts-nocheck`, no `any`, no `as any` and no `as unknown as`. Fix the design the check points to.

- **A real exception** lives in an override block in `eslint.config.js` and in the Exceptions section of the decision the check enforces, and needs the user's agreement.
- **Violations that predate a check** live in a baseline that may only shrink, and burn down by the ratchet below.

**Canonical example:** `test/pageGlobals.ts:13`, a typed global in place of `window as unknown as {...}`

```ts
declare global {
  interface Window {
    Chart: { getChart(canvas: Element): ChartInstance | undefined };
    __dt?: DataTransfer;
  }
}
```

### The ratchet

N is the number of violations when the check is turned on.

1. Each commit removes at least 10% of N, or one module's worth, until 15% of N or less is left.
2. Then each commit removes 5% of N, until 5% of N or less is left.
3. Then each commit removes 2.5% of N, or one violation.

The last, hardest violations go to the user as design questions, never as exceptions.

The ratchet applies only when fixing every violation won't fit one reviewable commit: roughly more than 10 sites across more than one module. Otherwise fix them all in the commit that turns the check on.

## Context

The checks in this repo steer an agent to the design the decisions ask for (decision 0001). An inline escape lets an agent make a check pass without making that change, out of sight of review. It turns every check into a suggestion. Keeping exceptions in config and in the decision puts each one in a file the user owns, beside the reason for it.

## Alternatives (rejected for new code)

| Approach                                  | Sites today                                | Why not                                         |
| ----------------------------------------- | ------------------------------------------ | ----------------------------------------------- |
| `// eslint-disable-next-line` at the site | 0                                          | Silences the check where no one reviews it      |
| `@ts-ignore` / `@ts-expect-error`         | 0                                          | Hides the type error instead of fixing it       |
| `as unknown as T` / `as any`              | 5 (`test/dashboards.spec.ts`, before 0002) | Tells the compiler to stop checking             |
| Fix every old violation before turning on | —                                          | Blocks a check on a migration too big to review |

## Exceptions

None. `src/loaders/isEnoentError.ts`'s override in `eslint.config.js` is decision 0004's exception, recorded there.

## Enforcement

All run by `bun check` and `bun check:commit`, and tested in `eslint-rules/noInlineEscapes.test.ts` against the real config.

- **`linterOptions.noInlineConfig`** in `eslint.config.js`: ESLint ignores inline config comments, so one can't switch a rule off.
- **`local/no-inline-escape-comments`** (`eslint-rules/no-inline-escape-comments.js`) fails on each such comment, and on `@ts-ignore`, `@ts-expect-error` and `@ts-nocheck`. `noInlineConfig` alone only warns, and ESLint's warning can't link this decision. The rule replaces `@typescript-eslint/ban-ts-comment`, whose message can't be customised (decision 0001), so that rule is off.
- **`no-restricted-syntax`** in the `**/*.ts` block, with three selectors:
  - `TSAsExpression > TSAsExpression.expression > TSUnknownKeyword.typeAnnotation` (`as unknown as`)
  - `TSAsExpression > TSAnyKeyword` (`as any`)
  - `:not(TSAsExpression) > TSAnyKeyword` (any other `any`)

  Each message names the typed alternatives: narrow the type, add a type guard, parse with Zod, or declare the global's type. They replace `@typescript-eslint/no-explicit-any`, whose message can't be customised, so that rule is off.

### Baselines

A check's baseline holds the violations that predate it. Two mechanisms, both run by `bun check`:

- **ESLint checks** use ESLint's bulk suppressions file, `eslint-suppressions.json` at the repo root, which `eslint .` reads by default. Create it when turning a rule on with `bunx eslint . --suppress-rule <rule>`, and shrink it with `--prune-suppressions` after fixing violations. A file with more violations of a rule than its count fails, and so does an entry that no longer matches anything (exit code 2). `bun check` must never pass `--pass-on-unpruned-suppressions`. Prettier ignores the file, since ESLint writes it. `scripts/eslintBaseline.test.ts` holds `bun check` to this behaviour. No file exists today: there's nothing to suppress.
- **Other checks** keep a known-violations list in the check, matched by file and line text, and compare against it with `compareToBaseline` (`scripts/baseline.ts`). Today that's `knownViolations` in `scripts/check-no-manual-interfaces-in-schemas.ts`, empty. The check fails on a violation not on the list and on an entry that no longer violates. Its test runs it against the repo.

Write new checks as ESLint rules where you can, so they use ESLint's file and need no list of their own.

### Changing a check needs the user's OK

A Claude Code `PreToolUse` hook, `scripts/claude_hooks/protect-checks.ts`, answers "ask" when an agent edits a check, its config or a baseline: `eslint.config.js`, `eslint-rules/`, `scripts/check-*.ts`, `scripts/baseline.ts`, `scripts/claude_hooks/`, every `tsconfig*.json`, `.claude/settings.json` and `eslint-suppressions.json`. It covers Edit, Write and MultiEdit, Bash commands that write those files (redirects, `tee`, `sed -i`, `perl -i`, `mv`, `cp`, `rm`, `git checkout`/`restore`), and `eslint --suppress-all` / `--suppress-rule`. The user sees the message and decides. It's a guard against quietly loosening a check, not a sandbox: a script that writes the file some other way gets through.

## Migration

The five `as unknown as` casts in `test/dashboards.spec.ts`, which reached `window` globals inside page code, now read `window` typed by `test/pageGlobals.ts`. No other escapes existed.
