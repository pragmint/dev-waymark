# Issue tracker: GitHub, after a backlog in the repo

Work moves through two places:

1. **Planning happens in the repo.** Ungroomed ideas live in `backlog.md` at the repo root, and planning docs such as `AUDIT.md` sit beside it. People groom them together through diffs and PRs, because they change a lot before they settle. Add an item to `backlog.md` only when someone says to, for example at the end of a grilling session.
2. **Specs and tickets live in GitHub Issues** on `pragmint/dev-waymark`. An item becomes an issue once it's groomed and ready for `/to-spec`. When it does, replace its `backlog.md` entry with a link to the issue.

## When a skill says "publish to the issue tracker"

Create a GitHub issue. `/to-spec` and `/to-tickets` always publish here, never to `backlog.md`.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** below.

## Conventions

Pass `--repo pragmint/dev-waymark` to every `gh` command. A clone can have more than one remote, so `gh` can't always infer the repo. If `gh` uses another host by default, set `GH_HOST=github.com`.

- **Create an issue**: `gh issue create --title "..." --body "..."`. Use a heredoc for multi-line bodies.
- **Read an issue**: `gh issue view <number> --json number,title,body,labels,comments`.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with appropriate `--label` and `--state` filters.
- **Make an issue a sub-issue of a parent**: `gh issue create --parent <parent> ...`, or `gh issue edit <parent> --add-sub-issue <child>` afterwards.
- **Comment on an issue**: `gh issue comment <number> --body "..."`
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **Close**: `gh issue close <number> --comment "..."`

The repo also has `Priority::High`, `Priority::Medium`, `Priority::Low` and `Blocked` labels for people to set by hand.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

GitHub shares one number space across issues and PRs, so a bare `#42` may be either: resolve with `gh pr view 42` and fall back to `gh issue view 42`.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: a single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body. `gh issue create --label wayfinder:map`.
- **Child ticket**: an issue linked to the map as a GitHub sub-issue (see **Make an issue a sub-issue of a parent**). Labels: `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once claimed, the ticket is assigned to the driving dev.
- **Blocking**: GitHub's native issue dependencies. Add an edge with `gh api --method POST repos/pragmint/dev-waymark/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`, where `<blocker-db-id>` is the blocker's numeric database id (`gh api repos/pragmint/dev-waymark/issues/<n> --jq .id`, not the `#number` or `node_id`). A ticket is unblocked when every blocker is closed.
- **Frontier query**: list the map's open children, drop any with an open blocker (`issue_dependencies_summary.blocked_by > 0`) or an assignee; first in map order wins.
- **Claim**: `gh issue edit <n> --add-assignee @me`, the session's first write.
- **Resolve**: `gh issue comment <n> --body "<answer>"`, then `gh issue close <n>`, then append a context pointer (gist + link) to the map's Decisions-so-far.

## Project board

The [dev-waymark board](https://github.com/orgs/pragmint/projects/3) has six Statuses: **Not done**, **Backlog**, **Ready**, **In progress**, **In review** and **Done**. `bun run sync:board` derives each card's Status from the repo ([decision 0007](../decisions/0007-derive-board-status-from-the-repo.md)). The first rule that matches wins:

1. `moves-manually` label → left alone, but kept in step with its issue status (see below).
2. Closed as not planned or duplicate → Not done.
3. Closed otherwise → Done.
4. Open and dragged by a person to Not done → the sync closes it as not planned.
5. An open ready-for-review PR that closes it → In review.
6. An open draft PR that closes it → In progress.
7. Open sub-issues → the least advanced of their Statuses.
8. A PR that closes it was closed unmerged, not counting PRs closed before it was revived → Not done.
9. `ready-for-agent` or `ready-for-human`, and dragged by a person to In progress → In progress.
10. `ready-for-agent` or `ready-for-human` → Ready.
11. Anything else, draft cards included → Backlog.

`needs-triage` and `needs-info` have no say. A card's last Status change counts as a drag when anyone but the `dev-waymark-board` App made it. So does a change to the issue's own status (the issue's Status dropdown on GitHub) made after the card last moved, to the column that status maps to. Drags take effect at the next sweep (within 5 minutes). What each drag does:

- **An issue to Not done**: the sync closes it as not planned. Use this to drop work.
- **An issue to In progress**: if it's labelled `ready-for-agent` or `ready-for-human`, it stays there, claiming the work before a PR exists. Otherwise it goes back.
- **An issue out of Not done**, or **reopening an issue closed as not planned or duplicate**: the sync revives it. It reopens the issue, adds the `revived` label and comments "Revived by @who" ("Revived from its issue status" when the status was changed, since GitHub doesn't say who changed it). Linked PRs closed unmerged before the revival stop counting for rule 8, so the issue doesn't fall straight back to Not done. The revival time is when `revived` was last added; reviving an issue a second time takes the label off and puts it back. A reopen counts only if it came after the sync last set the card, so reopens from before the sync ran, or on an issue whose card it has never set, revive nothing.
- **A draft card to Not done**: the sync archives it. Use this to throw away an idea that never became an issue.
- **Any other drag**, of an issue or a draft card: the sync puts the card back where the rules say.

The sync keeps each issue's own status in step with its card. Columns map to statuses as Not done ↔ Not planned (or Duplicate), Backlog ↔ Backlog, Ready ↔ Todo, In progress ↔ In progress, In review ↔ In review and Done ↔ Done. For an open issue whose card ends in Backlog, Ready, In progress or In review, the sync sets the status to match. A closed issue's status comes from GitHub when it closes, and an open issue at Not done (rule 8) keeps the status it had. A ready issue whose status says In progress keeps its claim once the sync has moved its card there.

An issue closed as completed with open sub-issues isn't finished: the sync reopens it with a comment naming them, and it takes its Status from rules 5 onward. One closed as not planned or duplicate stays closed, at Not done.

Labels the sync reads or writes:

- `moves-manually`: the rules leave the issue alone: no closes, reopens or revivals of their own. Add it to an odd case the rules get wrong, and move it by hand, by its card or its issue status: the sync keeps the two in step, whichever changed last. Moving the card to Done or Not done sets the status to Done or Not planned, which closes the issue; moving it out reopens it. Changing the status, or closing or reopening the issue, moves the card. A merged PR or a commit that closes it doesn't: the card stays where it is, and the sync sets the status back from the card, which reopens the issue. Move the card to Done once the work is checked.
- `revived`: the sync adds it when a person revives an issue. Don't add it by hand: the time it was last added is when the issue was revived.

The `sync-board` workflow (`.github/workflows/sync-board.yml`) runs as the `dev-waymark-board` App on every issue and PR event (and again 30 seconds later), and sweeps the whole board every 5 minutes. Only one run goes at a time; GitHub keeps just the newest waiting run, and the next sweep covers any it drops. Its summary lists each change with who last set an issue's card and when (GitHub doesn't say who last moved a draft card). The board's auto-add puts new issues on it; as a backstop, a run adds the issues it is about, and their parents, when they aren't there yet. It never adds anything else: sub-issues it reads only for their Status are left to auto-add sub-issues, and a sweep starts from the cards already on the board. The board runs only three of GitHub's built-in workflows: auto-add, auto-add sub-issues and auto-archive. Leave the rest off, "Sync with issue status" included: each sets a Status or closes an issue, and would fight the sync.

`dev-waymark-board` is a pragmint org GitHub App ([settings](https://github.com/organizations/pragmint/settings/apps/dev-waymark-board)), installed on dev-waymark only. It has only the permissions the sync needs: organization projects read and write, issues read and write, and pull requests read, plus the metadata read every App has. The workflow mints a short-lived token for it from two repo settings: the App's Client ID in the variable `BOARD_APP_CLIENT_ID` and its private key in the secret `BOARD_APP_PRIVATE_KEY`. If either is missing, the run fails and says which. No personal access token stands in for the App. To rotate the key, generate a new one in the App's settings, replace the secret, then delete the old key.

Run it yourself with `GH_HOST=github.com bun run sync:board all --dry-run` to see what it would change, or without `--dry-run` to apply it with your own `gh` token (which needs the `project` scope). Without `all` it syncs one issue or PR, read from `SUBJECT` (`issue` or `pull-request`) and `NUMBER`.
