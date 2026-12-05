# Backlog

Ungroomed work, groomed here through diffs. When an item is ready for `/to-spec`, it becomes a GitHub issue and its entry here is replaced with a link. See `docs/agents/issue-tracker.md`.

## Split CLAUDE.md into short summaries that point to docs/agents/

Each `CLAUDE.md` section becomes a one-paragraph summary that links to a `docs/agents/` file holding the detail. Wait until the `AUDIT.md` findings that rewrite parts of `CLAUDE.md` are resolved: the post-edit hook and error handler it describes no longer exist, and it describes architecture that has since changed.

## Decide how the repo's own skills and agents overlap with Matt Pocock's

Some repo tools and some of Matt Pocock's skills do similar jobs. Pick one tool for each job, or name the boundary between them:

- `/audit` and `code-standardizer` vs `/code-review`
- `bun-tester` vs `/tdd`
- `/fix-audit-finding` vs `/implement`
