---
id: '0003'
title: Move an inner try into its own function
status: accepted
date: 2026-12-04
scope:
  - '**/*.ts'
  - '**/*.tsx'
supersedes: []
superseded_by: null
enforcement:
  - mechanism: eslint-rule
    path: eslint-rules/no-nested-try.js
    gates: [check, check:commit]
---

# 0003. Move an inner try into its own function

## Decision

Never nest a `try` inside another `try` in the same function. Move the inner `try` into its own function that returns a result, and call it.

**Canonical example:** `src/db/appState/postgres.ts:74`

```ts
function decodeFilterTree(raw: string | null): FilterTree {
  if (!raw) return emptyTree();
  try {
    return FilterTreeSchema.parse(JSON.parse(raw));
  } catch {
    return emptyTree();
  }
}
```

## Context

Nested `try` blocks make it hard to see which `catch` handles which failure, and invite catching an error far from where it can be handled. A named function gives the inner failure a single place and a result type.

## Alternatives (rejected for new code)

| Approach              | Sites today | Why not                                  |
| --------------------- | ----------- | ---------------------------------------- |
| Nested `try` in place | 0           | Unclear which handler owns which failure |

## Exceptions

None.

## Enforcement

`local/no-nested-try` (`eslint-rules/no-nested-try.js`), registered in `eslint.config.js` for `**/*.ts` and `**/*.tsx`, run by `bun check` and `bun check:commit`. Message: "Nested try in one function. Move the inner try into its own function that returns a result, and call it. See docs/decisions/0003-no-nested-try.md". Test: `eslint-rules/no-nested-try.test.ts`.

## Migration

None: the rule has been on since before this record.
