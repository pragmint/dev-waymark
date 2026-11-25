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

One example:

- **`change_issue_type`**: adds `ticket_issue_type` to each pull request that mentions a ticket
  with an issue type: that issue type when all its tickets share one, otherwise `Mixed`. Waymark
  can then slice pull requests by issue type, which it can't do itself since it doesn't join
  pull requests to tickets. How a pull request with tickets of several types counts is this
  client's rule to change.

Delete it if this client doesn't want it.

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
