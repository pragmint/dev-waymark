# Apache Kafka's own jobs

Jobs only this client runs go here, one folder each, as in [`../../../jobs/`](../../../jobs/). A job
here replaces a shared job of the same name.

- **`change_issue_type`**: adds `ticket_issue_type` to each pull request that mentions a ticket
  with an issue type: that issue type when all its tickets share one, otherwise `Mixed`.

It is the same as the client template's example in
[`../../../templates/client-app/jobs/`](../../../templates/client-app/jobs/). Lead time by issue
type, or by month, is a breakdown of the tickets' `lead_time_hours` in Waymark, not a job.
