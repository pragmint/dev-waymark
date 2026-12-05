---
id: '0006'
title: Derive schema types with z.infer
status: accepted
date: 2026-12-04
scope:
  - 'src/schemas/**/*.ts'
supersedes: []
superseded_by: null
enforcement:
  - mechanism: fitness-script
    path: scripts/check-no-manual-interfaces-in-schemas.ts
    gates: [check]
---

# 0006. Derive schema types with z.infer

## Decision

In `src/schemas/`, never declare an `interface`. Define a Zod schema and derive its type: `export type Foo = z.infer<typeof FooSchema>`.

**Canonical example:** `src/schemas/dashboard.ts:8`

```ts
export type Dashboard = z.infer<typeof DashboardSchema>;
```

## Context

A hand-written interface beside a schema can drift from what the schema validates. Deriving the type keeps the runtime check and the static type the same thing. See [Zod Schema Conventions](../agents/zod-schema-conventions.md).

## Alternatives (rejected for new code)

| Approach                       | Sites today | Why not                             |
| ------------------------------ | ----------- | ----------------------------------- |
| `export interface Foo { ... }` | 0           | Drifts from the schema it describes |

## Exceptions

- A schema using `.passthrough()` with `.transform()`, where `z.infer<>` gives the input shape: a manual `type` (never an `interface`) with a comment saying why. See [Zod Schema Conventions](../agents/zod-schema-conventions.md).

## Enforcement

`scripts/check-no-manual-interfaces-in-schemas.ts`, run by `bun check`. Message: "Manual interface in src/schemas/. Define a Zod schema and derive the type from it: `export type Foo = z.infer<typeof FooSchema>`. See docs/decisions/0006-derive-schema-types-with-z-infer.md". Test: `scripts/check-no-manual-interfaces-in-schemas.test.ts`.

## Migration

None: the script has run since before this record.
