---
id: '0007'
title: Derive each board card's Status from the repo, in one pure planner run as the board App
status: accepted
date: 2026-12-07
scope:
  - 'scripts/sync-board.ts'
  - 'scripts/syncBoard/**'
  - '.github/workflows/sync-board.yml'
supersedes: []
superseded_by: null
enforcement:
  - mechanism: test
    path: scripts/syncBoard/planBoard.test.ts
    gates: [test]
  - mechanism: test
    path: scripts/syncBoard/syncBoard.test.ts
    gates: [test]
---

# 0007. Derive each board card's Status from the repo, in one pure planner run as the board App

## Decision

A card's Status on the dev-waymark board (https://github.com/orgs/pragmint/projects/3) is derived from the repo by a fixed list of rules, first match wins, and only `bun run sync:board` sets it. Add or change a rule in `planBoard` (`scripts/syncBoard/planBoard.ts`) and the modules it calls, `boardStatus.ts` and `issueChanges.ts`, with a test at the planner. All GitHub I/O stays in the thin shell: `readBoard.ts` reads a snapshot through `gh`, `applyChanges.ts` makes the planned changes, `syncBoard.ts` wires them, and `boardSummary.ts` reports them.

**Canonical example:** `scripts/syncBoard/planBoard.ts:31`

```ts
/** Works out every change that brings the board in line with the repo. Pure: snapshot in, changes out. */
export function planBoard(snapshot: Snapshot): PlannedChange[] {
```

The rules, first match wins:

1. `moves-manually` → left alone, except that its card follows a change to its issue status.
2. Closed as not planned or duplicate → Not done.
3. Closed otherwise → Done.
4. Open and dragged by a person to Not done → closed as not planned.
5. Open ready-for-review PR → In review.
6. Open draft PR → In progress.
7. Open sub-issues → the least advanced of their Statuses.
8. A linked PR closed unmerged, ignoring PRs closed before a revival → Not done.
9. `ready-for-*` label and dragged by a person to In progress → In progress.
10. `ready-for-*` label → Ready.
11. Anything else, draft cards included → Backlog.

An issue closed as completed with open sub-issues is reopened first, with a comment naming them (the JTSC sub-issue revival, narrowed so a Feature isn't shown Done while its Tasks are open), and then takes its Status from rules 5 onward. Once its sub-issues have all closed, the sync closes it as completed again, unless a person has reopened or dragged it since. One closed as not planned or duplicate stays closed, at Not done: JTSC reopened a parent on any close reason, which would undo a drag to Not done. `needs-triage` and `needs-info` have no say.

Drags and revivals are turned into issue changes in `scripts/syncBoard/issueChanges.ts`, before the rules run. A drag counts only if it's later than whatever it would undo: a drag to Not done must be later than the issue's last reopen and revival, and a drag out of Not done later than the close or PR close that put it there. Reviving (a person dragging an issue out of Not done, or reopening one closed as not planned or duplicate) reopens the issue, adds the `revived` label and comments "Revived by @who". A reopen revives only if it is later than the App's last Status change on the card, and never on a card the App has never set, so reopens from before the sync existed don't revive on its first sweep. The revival time is when `revived` was last added, read from the issue's `LabeledEvent` timeline, so reviving again takes the label off and puts it back. A draft card at Not done is archived: the sync never puts one there, so a person did.

The sync keeps each issue's own status (GitHub's issue status, read from the repo's `planningStatuses`) in step with its card, in `scripts/syncBoard/issueStatus.ts`. Columns map to statuses one to one, except that Not done takes Not planned and is matched by Duplicate too. For an issue the rules drive, it sets the status only while the issue stays open in an open column (Backlog, Ready, In progress, In review): a closed issue's status comes from GitHub when it closes, and an open one at Not done (rule 8) keeps its status rather than being closed by it. A person's change to the status counts as a drag to the matching column, so a status set to In progress claims a ready issue, and one set out of Not done revives it, commenting "Revived from its issue status". A ready issue whose card the sync has moved to In progress keeps its claim while its status says In progress. A `moves-manually` issue follows whichever side changed last: a status change moves its card, and a card move sets its status, closing or reopening it. GitHub records no event for a status change, and a card move doesn't touch the issue's `updatedAt`, so an issue updated after the last thing on its timeline and its last edit had its status changed then; a close or reopen sets the status too, except a close by a merged PR or a commit, which nobody chose, so it moves no `moves-manually` card. A repo without issue statuses has its statuses left alone.

The sync runs as the `dev-waymark-board` GitHub App, through `.github/workflows/sync-board.yml`: on issue and PR events with a rerun 30 seconds later, every 5 minutes, and on `workflow_dispatch`. Runs share one concurrency group, so only one runs at a time: two at once can each act on the same parent card and, say, revive it twice. Because every write the sync makes is the App's, a card's last Status change by anyone else is a person's drag, read from the issue's `ProjectV2ItemStatusChangedEvent` timeline. The App's login lives in one place, `boardApp` in `boardConstants.ts`; GraphQL names it `dev-waymark-board` and REST `dev-waymark-board[bot]`, and both count as the App. The board's built-in Status workflows are off.

## Context

GitHub Projects' built-in workflows move a card only on the event they watch, so cards drift: nothing derives Status from linked PRs, sub-issues or labels, and nothing sweeps the board back into line when an event is missed. No app we looked at does either. The JTSC repo (joshuatreeshakespeare/website) already had a sync that derives Status from the repo; this is a port of it, extended with label-based Ready and Backlog, drags, revival, draft cards and the `moves-manually` opt-out. Spec: https://github.com/pragmint/dev-waymark/issues/63.

Keeping every rule in one pure planner means each rule, drag and revival case is a test that feeds a snapshot in and asserts on the planned changes, without calling GitHub. A dry run prints the same plan the live run applies.

## Alternatives (rejected for new code)

| Approach                                       | Sites today | Why not                                                                    |
| ---------------------------------------------- | ----------- | -------------------------------------------------------------------------- |
| Built-in Projects workflows                    | 0 (off)     | Move a card only on the event they watch, so the board drifts              |
| A third-party board app                        | 0           | None derives Status from linked PRs or sweeps drift                        |
| Rules spread across the shell's read and write | 0           | Can't be tested without GitHub, and the dry run could differ from the run  |
| A personal access token                        | 0           | Writes tied to one person, and a person's drag can't be told from the sync |

## Exceptions

None. Known gaps: the sync reads only a card's current Status and who last set it, not the Status a drag started from, so any person's drag of an issue the rules had at Not done counts as a drag out of Not done and revives it, even when the card hadn't been moved to Not done yet. A status change is seen only until something else happens to the issue: changed and then commented on before the next sweep, it loses to the card. GitHub's own status changes (to In review when a PR that closes the issue opens, say) count as a person's, which matters only when they disagree with the rules about Not done or In progress. And a ready issue whose card the rules moved to In progress for a draft PR keeps its claim if the PR disappears without closing.

## Enforcement

`scripts/syncBoard/planBoard.test.ts` covers each rule at the planner; `scripts/syncBoard/syncBoard.test.ts` covers the shell with a stand-in `gh` that records commands; `boardSummary.test.ts` and `gh.test.ts` cover the rest. `bun test` runs them and `bun check` type-checks and lints `scripts/`, so CI and the Stop and pre-commit gates hold them.

The workflow fails with an error linking https://github.com/pragmint/dev-waymark/issues/69 when the `BOARD_APP_CLIENT_ID` variable or the `BOARD_APP_PRIVATE_KEY` secret is missing.

## Migration

None: the board is new.
