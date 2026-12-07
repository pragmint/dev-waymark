---
id: '0005'
title: Server code never imports frontend scripts
status: accepted
date: 2026-12-04
scope:
  - 'src/**/*.ts'
  - 'src/**/*.tsx'
supersedes: []
superseded_by: null
enforcement:
  - mechanism: eslint-rule
    path: eslint.config.js
    gates: [check, check:commit]
---

# 0005. Server code never imports frontend scripts

## Decision

Code in `src/` outside `src/frontend/` never imports from `src/frontend/scripts/`. A type both sides need lives in `src/schemas/`; logic both sides need lives in `src/domain/`. Frontend scripts import them from there.

**Canonical example:** `src/frontend/scripts/filters.ts:9`

```ts
import { cloneTreeWithoutKey } from '../../schemas/filterTree';
```

## Context

Frontend scripts are bundled for the browser and touch the DOM. A server module that imports one pulls browser code into the server and couples domain logic to a page's script. Shared code belongs in the layers both may depend on.

## Alternatives (rejected for new code)

| Approach                                  | Sites today | Why not                               |
| ----------------------------------------- | ----------- | ------------------------------------- |
| Import the type or helper from the script | 0           | Couples server layers to browser code |

## Exceptions

None. This decision covers only frontend scripts; imports of other `src/frontend/` modules are not covered by a check yet.

## Enforcement

`no-restricted-imports` with the group `*/frontend/scripts/*`, in the `eslint.config.js` block for `src/**` that ignores `src/frontend/**`, run by `bun check` and `bun check:commit`. Message: "Server code must not import frontend scripts. Move shared types to src/schemas/ and shared logic to src/domain/, and import them from there. See docs/decisions/0005-server-code-never-imports-frontend-scripts.md". Test: `eslint-rules/noFrontendScriptImports.test.ts`.

## Migration

None: the rule has been on since before this record.
