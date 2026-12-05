# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase. This repo is single-context.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root.
- **`docs/decisions/`**: read the decisions that touch the area you're about to work in. Their `scope` globs say which files each one governs. Decisions with `status: accepted` are binding.

If either doesn't exist yet, **proceed silently**. Don't flag its absence and don't suggest creating it upfront. The `/domain-modeling` skill (reached through `/grill-with-docs` and `/improve-codebase-architecture`) creates `GLOSSARY.md` when the first term is resolved.

## Writing a decision

Decisions use the template the design decision audit reads: `.claude/skills/design-decision-audit/decision-template.md`. Save each one as `docs/decisions/NNNN-slug.md`, numbered one past the highest existing number. This replaces the default `docs/adr/` layout and short ADR format: the audit reads each decision's `scope`, `enforcement` and Exceptions, so every decision needs them.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag decision conflicts

If your output contradicts an existing decision, surface it explicitly rather than silently overriding:

> _Contradicts decision 0007 (parse dates with parseDate()), but worth reopening because…_
