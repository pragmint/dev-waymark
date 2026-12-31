# Dev Waymark

Waymark browses and charts engineering entities from a pipeline snapshot. This glossary fixes the words used about the product and about how the repo is kept consistent.

## Setting up a client

**Client repo**:
The repo that holds one client's config, custom jobs and custom connectors. The client's organisation owns it, and it's never a fork of dev-waymark.
_Avoid_: client bundle, client app, template (the starting copy a client repo is made from)

**Source system**:
An outside tool whose records a client's pipeline reads, such as GitHub or Jira.
_Avoid_: source (on its own)

**Connector**:
The code that fetches records from one source system.
_Avoid_: source, source module

**Standard connector**:
A connector that ships with dev-waymark and comes with the pin.
_Avoid_: default source, template connector, built-in connector

**Custom connector**:
A connector kept in a client repo. It adds a source system, or extends or replaces a standard connector.
_Avoid_: client source, plugin

**Snapshot**:
One build of a client's tables, never changed once written. Waymark reads the published one.
_Avoid_: source, dataset

**Pin**:
The dev-waymark version a client repo says it runs. It covers all of dev-waymark's code in that client's pipeline, shared jobs and standard connectors included, but not the deployed Waymark app.
_Avoid_: ref, lock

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
