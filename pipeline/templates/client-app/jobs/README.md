# This client's own jobs

One folder per job, each a `job.toml` and a `query.sql` that follow the pipeline's
[table contract](https://github.com/pragmint/dev-waymark/blob/main/pipeline/CONTRACT.md). A job
here runs on top of the shared jobs, and replaces a shared job of the same name.

Every job writes entities: `entity_type` in its `job.toml` makes each of its rows an entity of
that type, and `adds_to` adds each row's columns as metadata to an existing type's entities.

A job adds facts: it makes entities a person could point at, or adds a value to one entity. It
never groups entities into a new type, such as lead time per issue type or per month: Waymark's
filters and visualizations answer those over any date range, filter and breakdown, with
drill-down to the tickets behind each number. The rule is in
[CONTRACT.md](https://github.com/pragmint/dev-waymark/blob/main/pipeline/CONTRACT.md#what-a-job-writes).

The examples, each a fact Waymark filters and charts but can't work out itself, since it doesn't
join one entity type to another:

- **`change_issue_type`**: adds `ticket_issue_type` to each pull request that mentions a ticket
  with an issue type: that issue type when all its tickets share one, otherwise `Mixed`. How a
  pull request with tickets of several types counts is this client's rule to change.
- **`ticket_status_changes`**: one `ticket_status_change` per move in an issue's status history,
  with the statuses, status groups and Jira categories it moved between and
  `hours_in_from_status`, how long the ticket sat in the status it left. Time spent in one status
  group, such as design, is a breakdown of that in Waymark.
- **`ticket_cycle_time`**: adds to each ticket `started_at` (its first move into an in-progress
  category), `finished_at` (its last move into done, while it stays done), `cycle_time_hours`
  between them, `reopened_count` and `returned_to_todo_count`.
- **`change_reviews`**: one `change_review` per submitted pull request review, with its
  `reviewer` and `state`.
- **`change_review_activity`**: adds to each reviewed pull request `review_count`,
  `reviewer_count`, `first_review_at`, `first_approved_at`, `changes_requested_count` and
  `hours_to_first_review`.
- **`sprints`**: one `sprint` per sprint on the boards in `jira.sprint_boards`, with its `state`,
  `goal` and dates. A future sprint on Jira Server has no date until it starts, so it isn't one
  yet.
- **`ticket_sprint_links`**: one `ticket_sprint_link` per ticket in a sprint, with the sprint's
  name and state and `done_in_sprint`: whether the ticket was resolved between the sprint's start
  and its completion.
- **`ticket_sprint_count`**: adds `sprint_count` to each ticket that has been in a sprint. More
  than one means it was carried over.

Delete the sprint jobs if this client doesn't use sprints, and any other this client doesn't
want. Whether a ticket is fast, slow or stale, and how many there are, is a filter or
visualization in Waymark, not a job.

Changes go through pull requests, and the `jobs` workflow does the rest:

1. **Open a PR.** The workflow previews each job the PR changes: it builds the last extract with
   that job at the PR's version, verifies the lineage of every table, and saves the snapshot
   without publishing it. A failed preview fails the check.
2. **Merge it.** The workflow promotes each changed job: the same preview, then the version is
   made active. The next hourly run of the `pipeline` workflow publishes it.

To try a job locally first, from a checkout of `pragmint/dev-waymark`, in `pipeline/`:

```sh
uv run python orchestrate.py --client <this repo>/clients/<client>.toml \
  --bucket-url "$BUCKET_URL" --shared-url "$SHARED_URL" \
  preview change_issue_type <this repo>/jobs/change_issue_type
```

Deleting a folder doesn't stop the job: the registry can't retire a job yet, so the workflow warns
and its last active version keeps running.
