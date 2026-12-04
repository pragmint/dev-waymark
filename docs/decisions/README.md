# Decisions

Each file here records one way of doing something in this repo, so that there's only one way to do it. A decision with `status: accepted` is binding on the files its `scope` globs match, apart from those its Exceptions section lists.

## Writing one

1. Copy [the decision template](../../.claude/skills/design-decision-audit/decision-template.md) to `NNNN-slug.md`, numbered one past the highest file here.
2. Fill in every section. Name a real `file:line` as the canonical example.
3. Record how it's enforced. Prefer a deterministic gate (formatter, type checker, lint rule, fitness script or test) run by `bun check`. `mechanism: none` is allowed, but the design decision audit then reports the decision as unenforced.
4. Fix existing violations before you turn enforcement on.

When a decision changes, write a new one that `supersedes` the old one, and set `superseded_by` on the old one.
