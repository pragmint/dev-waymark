# Apache Kafka's own jobs

Jobs only this client runs go here, one folder each, as in [`../../../jobs/`](../../../jobs/). A job
here replaces a shared job of the same name.

They are the client template's examples in
[`../../../templates/client-app/jobs/`](../../../templates/client-app/jobs/), which describes each:
`change_issue_type`, `ticket_status_changes`, `ticket_cycle_time`, `change_reviews` and
`change_review_activity`. The template's sprint jobs aren't here: no Kafka issue is in a sprint,
and Apache's Jira only serves the agile API to a logged-in user. A test checks that these copies
match the template's.

Lead time by issue type, or by month, is a breakdown of the tickets' `lead_time_hours` in
Waymark, not a job.
