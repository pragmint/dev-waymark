---
id: '0001'
title: A check's failure message names the fix and its decision
status: accepted
date: 2026-12-04
scope:
  - 'eslint-rules/**'
  - 'eslint.config.js'
  - 'scripts/check-*.ts'
  - 'scripts/claude_hooks/**'
supersedes: []
superseded_by: null
enforcement:
  - mechanism: test
    path: scripts/checkMessages.test.ts
    gates: [stop]
---

# 0001. A check's failure message names the fix and its decision

## Decision

Every check's failure message says what to do instead and links the decision in `docs/decisions/` that the check enforces. Every check has a test that fails on the wrong pattern and passes on the right one. A check exposes its messages as data: an ESLint rule in `meta.messages`, a rule option in its `message`, and a fitness script or Claude hook script as an exported `messages` object.

**Canonical example:** `eslint-rules/no-inline-enoent-check.js:10`

```js
messages: {
  noInlineEnoentCheck:
    'Inline ENOENT check. Call isEnoentError(error) from src/loaders/isEnoentError.ts instead. See docs/decisions/0004-check-enoent-with-isenoenterror.md',
},
```

## Context

The checks are there to steer an agent to the design this repo wants. A message that only says what's wrong ("Nested try statements are not allowed") leaves the agent to invent a way past it, and the easiest ways are workarounds: a disable comment, a cast, a weaker config. A message that names the fix and links the decision gives it the right move and the reason for it.

## Alternatives (rejected for new code)

| Approach                                   | Sites today | Why not                                                 |
| ------------------------------------------ | ----------- | ------------------------------------------------------- |
| Message says only what's wrong             | 0           | Leaves the fix to guesswork                             |
| Fix described only in CLAUDE.md or docs    | —           | An agent reading a failure may never open them          |
| Rule tested with `RuleTester` in isolation | —           | Misses a rule dropped from, or misscoped in, the config |

## Exceptions

Built-in rules whose message can't be customised, such as `@typescript-eslint/no-explicit-any`. The decision that turns one on records its fix instead.

## Enforcement

`scripts/checkMessages.test.ts` (under `bun test`, run at the Stop gate) reads every check's messages: each custom rule's `meta.messages`, each `message` option in `eslint.config.js`, the `messages` exported by each `scripts/check-*.ts` that `bun check` runs, and those exported by each `scripts/claude_hooks/*.ts`. It fails if a message links no decision, or links one that doesn't exist or isn't accepted.

Each custom rule's test lints samples with the repo's real config through `eslint-rules/lintSample.ts`, for example `eslint-rules/no-nested-try.test.ts`.

## Migration

The messages of `no-nested-try`, `no-inline-enoent-check`, the `no-restricted-imports` block and `check-no-manual-interfaces-in-schemas.ts` were rewritten to name the fix and link decisions 0003 to 0006, recorded with this one.
