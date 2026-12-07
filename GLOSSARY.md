# Dev Waymark

Waymark browses and charts engineering entities from a pipeline snapshot. This glossary fixes the words used about the product and about how the repo is kept consistent.

## Keeping the repo consistent

**Decision**:
A record in `docs/decisions/` of the one way this repo does a recurring task.
_Avoid_: ADR, convention, standard

**Check**:
A deterministic tool that enforces a decision: a lint rule, `tsc`, a fitness script or a test. Its failure message names the right fix and the decision it enforces.
_Avoid_: guardrail, enforcement mechanism

**Gate**:
A point in the workflow where checks run and can block: the Stop hook, pre-commit or CI.
_Avoid_: hook (unless naming the Claude Code feature itself)

**Exception**:
A path a decision deliberately doesn't govern, listed in the decision's Exceptions section and in the check's config.
_Avoid_: waiver, carve-out

**Baseline**:
The recorded violations that predate a check. It may only shrink, and it burns down by the ratchet.
_Avoid_: suppression, allowlist, grandfathered

**Ratchet**:
Burning a baseline down in fixed steps, one commit at a time. The last, hardest violations become design questions for the user, not exceptions.
_Avoid_: cleanup pass
