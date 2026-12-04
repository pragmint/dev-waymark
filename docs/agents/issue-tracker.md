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
