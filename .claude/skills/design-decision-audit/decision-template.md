---
id: 'NNNN'
title: <Imperative rule, e.g. "Parse server-side dates with parseDate()">
status: proposed # proposed | accepted | rejected | superseded
date: YYYY-MM-DD
scope:
  - 'src/**/*.ts' # globs this decision governs
supersedes: [] # ids this replaces
superseded_by: null
enforcement: # deterministic gates only. Empty means unenforced.
  - mechanism: none # formatter | tsc | eslint-config | eslint-rule | fitness-script | test | claude-hook
    path: null # e.g. eslint-rules/no-raw-date-parse.js
    gates: [] # e.g. [check, check:commit, ci]
---

# NNNN. <Title>

## Decision

<One or two sentences an agent can act on: "Do X, using Y, in Z." No hedging.>

**Canonical example:** `path/to/file.ts:LINE`

```ts
// the smallest copyable excerpt that shows the right way
```

## Context

<Why the decision is needed: what ambiguity existed, and what went wrong or could go wrong.>

## Alternatives (rejected for new code)

| Approach | Sites today                 | Why not    |
| -------- | --------------------------- | ---------- |
| <way B>  | N (`a.ts:12`, `b.ts:40`, …) | <one line> |

## Exceptions

<Where the rule deliberately doesn't apply, as file paths or globs, each with its reason. The design
decision audit skips everything listed here. "None" is a valid answer.>

## Enforcement

<The mechanism, the rule name or selector or check logic, the error message (it names the correct
approach and this doc), and the gates that run it. Once it's in place, also give the exact paths
and the test that proves the rule fails on the wrong approach.>

## Migration

<The sites that violated the decision when enforcement was turned on, and how each was fixed. If
there were too many for one commit, name the baseline that holds them and the ratchet step reached
(decision 0002).>
