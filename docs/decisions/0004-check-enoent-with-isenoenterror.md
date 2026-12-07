---
id: '0004'
title: Check for ENOENT with isEnoentError()
status: accepted
date: 2026-12-04
scope:
  - '**/*.ts'
  - '**/*.tsx'
supersedes: []
superseded_by: null
enforcement:
  - mechanism: eslint-rule
    path: eslint-rules/no-inline-enoent-check.js
    gates: [check, check:commit]
---

# 0004. Check for ENOENT with isEnoentError()

## Decision

To tell whether an error is a missing file, call `isEnoentError(error)` from `src/loaders/isEnoentError.ts`. Don't compare `error.code` with `'ENOENT'` inline.

**Canonical example:** `test/runDevenv.ts:30`

```ts
const error = await spawnCommand('devenv', args).catch(e => e);
if (error === undefined) return;
if (!isEnoentError(error)) throw error;
```

## Context

An inline `error.code === 'ENOENT'` needs a cast or an unchecked property access on an `unknown` error. `isEnoentError` is a type guard that narrows the error to `NodeJS.ErrnoException` safely.

## Alternatives (rejected for new code)

| Approach                         | Sites today | Why not                                 |
| -------------------------------- | ----------- | --------------------------------------- |
| `error.code === 'ENOENT'` inline | 0           | Needs a cast; no narrowing of `unknown` |

## Exceptions

- `src/loaders/isEnoentError.ts`: the one implementation of the check (rule turned off for it in `eslint.config.js`).

## Enforcement

`local/no-inline-enoent-check` (`eslint-rules/no-inline-enoent-check.js`), run by `bun check` and `bun check:commit`. Message: "Inline ENOENT check. Call isEnoentError(error) from src/loaders/isEnoentError.ts instead. See docs/decisions/0004-check-enoent-with-isenoenterror.md". Test: `eslint-rules/no-inline-enoent-check.test.ts`.

## Migration

None: the rule has been on since before this record.
